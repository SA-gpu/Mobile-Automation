import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Capabilities, Options, Services } from '@wdio/types';

const execFileAsync = promisify(execFile);

type AnyCapabilities =
  | Capabilities.TestrunnerCapabilities
  | Capabilities.ResolvedTestrunnerCapabilities;

interface Device {
  name: string;
  udid: string;
  state: string;
  isAvailable?: boolean;
  /** Runtime key from simctl, e.g. `com.apple.CoreSimulator.SimRuntime.iOS-27-3`. */
  runtime?: string;
}

export interface SimulatorServiceOptions extends Services.ServiceOption {
  /** Simulator name, e.g. `iPhone 17`. Falls back to the iOS capability. */
  deviceName?: string;
  /** Runtime, e.g. `27.3`. Falls back to the iOS capability. */
  platformVersion?: string;
  /** Shut the simulator down in `onComplete` if this run started it. Default true. */
  shutdown?: boolean;
}

/**
 * Launcher-only service that shuts the iOS simulator down when the run ends.
 *
 * Appium's XCUITest driver boots the simulator during session creation and
 * leaves it running afterwards, so without this every iOS run leaks a booted
 * simulator. Android has the equivalent in `services/emulator`.
 *
 * Only shuts down a simulator this run started: if it was already booted
 * before the run, it is left alone, matching the emulator service's behaviour.
 * Set KEEP_SIMULATOR=1 to leave it running regardless.
 */
export default class SimulatorService implements Services.ServiceInstance {
  options: SimulatorServiceOptions;
  capabilities?: WebdriverIO.Capabilities;
  config?: Options.Testrunner;

  private deviceName = '';
  private platformVersion = '';
  private targetUdid = '';
  /** UDIDs already booted before the run, so we leave them alone. */
  private preBooted = new Set<string>();

  constructor(
    options: SimulatorServiceOptions = {},
    capabilities?: AnyCapabilities,
    config?: Options.Testrunner,
  ) {
    this.options = options;
    this.capabilities = capabilities as WebdriverIO.Capabilities | undefined;
    this.config = config;
  }

  /** Only the iOS run has a simulator to shut down. */
  static shouldRun(
    _options: Services.ServiceOption,
    capabilities: AnyCapabilities,
  ): boolean {
    return hasIosCapability(capabilities);
  }

  async onPrepare(
    _config: Options.Testrunner,
    capabilities: AnyCapabilities,
  ): Promise<void> {
    if (!hasIosCapability(capabilities)) return;

    const { deviceName, platformVersion } = this.readCapabilities(capabilities);
    this.deviceName = this.options.deviceName ?? deviceName;
    this.platformVersion = this.options.platformVersion ?? platformVersion;

    const devices = await this.listDevices().catch(() => [] as Device[]);
    this.preBooted = new Set(
      devices.filter((d) => d.state === 'Booted').map((d) => d.udid),
    );

    const target = this.pickDevice(devices);
    if (target) {
      this.targetUdid = target.udid;
      const note = this.preBooted.has(target.udid) ? ' (already booted; will leave it up)' : '';
      // eslint-disable-next-line no-console
      console.log(`[simulator] Watching ${target.name} (${target.udid})${note}.`);
    }
    // If we can't identify it up front, onComplete falls back to matching by name.
  }

  async onComplete(): Promise<void> {
    if (this.options.shutdown === false || process.env.KEEP_SIMULATOR === '1') return;

    try {
      const devices = await this.listDevices();
      const target =
        devices.find((d) => d.udid === this.targetUdid) ?? this.pickDevice(devices);

      // Leave a simulator alone if it was already up before this run, or if
      // Appium never booted one (e.g. the run failed before session creation).
      if (!target || target.state !== 'Booted') return;
      if (this.preBooted.has(target.udid)) return;

      await execFileAsync('xcrun', ['simctl', 'shutdown', target.udid], { timeout: 60_000 });
      await this.waitForShutdown(target.udid, 30_000);
      // eslint-disable-next-line no-console
      console.log(`[simulator] Shut down ${target.name} (${target.udid}).`);
    } catch {
      // Nothing useful to do; the simulator may already be gone.
    }
  }

  private async waitForShutdown(udid: string, timeout: number): Promise<void> {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      const devices = await this.listDevices().catch(() => [] as Device[]);
      if (!devices.some((d) => d.udid === udid && d.state === 'Booted')) return;
      await sleep(500);
    }
  }

  private async listDevices(): Promise<Device[]> {
    const { stdout } = await execFileAsync(
      'xcrun',
      ['simctl', 'list', 'devices', 'available', '--json'],
      { timeout: 30_000, maxBuffer: 10 * 1024 * 1024 },
    );
    const runtimes =
      (JSON.parse(stdout) as { devices?: Record<string, Device[]> }).devices ?? {};
    // The runtime identifies the group; devices don't carry it themselves.
    return Object.entries(runtimes).flatMap(([runtime, list]) =>
      (list ?? []).map((d) => ({ ...d, runtime })),
    );
  }

  /** Prefer the requested name + runtime; fall back to the name alone. */
  private pickDevice(devices: Device[]): Device | undefined {
    const byName = devices.filter((d) => d.name === this.deviceName && d.isAvailable !== false);
    if (byName.length === 0) return undefined;
    if (!this.platformVersion) return byName[0];

    // Runtime keys look like `com.apple.CoreSimulator.SimRuntime.iOS-27-3`.
    const wanted = `iOS-${this.platformVersion.replace(/\./g, '-')}`;
    return byName.find((d) => d.runtime?.endsWith(wanted)) ?? byName[0];
  }

  private readCapabilities(capabilities: AnyCapabilities): {
    deviceName: string;
    platformVersion: string;
  } {
    const list: unknown[] = Array.isArray(capabilities) ? capabilities : [capabilities];
    for (const raw of list) {
      const cap = raw as Record<string, unknown>;
      const target = (cap?.alwaysMatch ?? cap) as Record<string, unknown> | undefined;
      if (!target) continue;
      if (!String(target.platformName ?? '').toLowerCase().includes('ios')) continue;
      return {
        deviceName: String(target['appium:deviceName'] ?? ''),
        platformVersion: String(target['appium:platformVersion'] ?? ''),
      };
    }
    return { deviceName: '', platformVersion: '' };
  }
}

function hasIosCapability(capabilities: AnyCapabilities): boolean {
  return JSON.stringify(capabilities ?? '').toLowerCase().includes('ios');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
