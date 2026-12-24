import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import type { Capabilities, Options, Services } from '@wdio/types';

const execFileAsync = promisify(execFile);

export interface EmulatorServiceOptions extends Services.ServiceOption {
  /** AVD name, as listed by `emulator -list-avds`. */
  avd?: string;
  /** SDK root. Falls back to ANDROID_HOME / ANDROID_SDK_ROOT, then the emulator on PATH. */
  sdkRoot?: string;
  /** Console port; the adb serial becomes `emulator-<port>`. Default 5554. */
  port?: number;
  /** GPU backend. `host` is the default because `swiftshader_indirect` produces blank screenshots. */
  gpu?: string;
  /** Boot timeout in ms. Default 5 minutes (cold boot of a fresh AVD can be slow). */
  bootTimeout?: number;
  /** Kill the emulator in `onComplete` if this service started it. Default true. */
  shutdown?: boolean;
  /** Extra args passed to the emulator binary. */
  extraArgs?: string[];
}

type AnyCapabilities =
  | Capabilities.TestrunnerCapabilities
  | Capabilities.ResolvedTestrunnerCapabilities;

/**
 * Launcher-only WebdriverIO service that boots an Android emulator before the
 * Appium service starts, and optionally shuts it down afterwards.
 *
 * There is no published WebdriverIO emulator service. UiAutomator2's
 * `appium:avd` capability can launch an AVD, but doing it here keeps control of
 * the launch flags (gpu, snapshot, a detached process with its own log), reuse
 * detection, the deviceName rewrite, and guarantees shutdown even when the run
 * fails before a session is created.
 *
 * Registered in wdio.android.conf.ts by passing the class itself, because
 * WebdriverIO resolves string names as npm packages. Every hook runs in the
 * launcher process; workers only construct an inert instance.
 */
export default class EmulatorLauncher implements Services.ServiceInstance {
  options: EmulatorServiceOptions;
  capabilities?: WebdriverIO.Capabilities;
  config?: Options.Testrunner;

  private startedByUs = false;
  private serial = '';
  private adbPath = '';
  private logFile = '';

  constructor(
    options: EmulatorServiceOptions = {},
    capabilities?: AnyCapabilities,
    config?: Options.Testrunner,
  ) {
    this.options = options;
    this.capabilities = capabilities as WebdriverIO.Capabilities | undefined;
    this.config = config;
  }

  /** Only the Android run needs an emulator. */
  static shouldRun(
    _options: Services.ServiceOption,
    capabilities: AnyCapabilities,
  ): boolean {
    return hasAndroidCapability(capabilities);
  }

  async onPrepare(
    _config: Options.Testrunner,
    capabilities: AnyCapabilities,
  ): Promise<void> {    if (!hasAndroidCapability(capabilities)) return;

    const { emulatorPath, adbPath, sdkRoot } = await this.resolveSdk();
    this.adbPath = adbPath;

    const port = this.options.port ?? 5554;
    const serial = `emulator-${port}`;
    this.serial = serial;

    const avd = this.options.avd ?? (await firstAvd(emulatorPath));
    if (!avd) {
      throw new Error(
        '[emulator] No AVD name given and none found. Create one, or set `avd` in the service options.',
      );
    }

    // Reuse an emulator that is already running rather than booting a second one.
    const running = await this.runningEmulators();
    if (running.length > 0) {
      const match = running.find((e) => e.avd === avd) ?? running[0];
      this.serial = match.serial;
      this.alignDeviceName(capabilities, match.serial);
      // eslint-disable-next-line no-console
      console.log(`[emulator] Using already-running ${match.serial} (${match.avd}).`);
      return;
    }

    fs.mkdirSync(path.resolve('./logs'), { recursive: true });
    this.logFile = path.resolve('./logs/emulator.log');
    // spawn needs a real file descriptor, not a Stream: open the log for append.
    const logFd = fs.openSync(this.logFile, 'a');

    const args = [
      '-avd', avd,
      '-port', String(port),
      // `host` avoids the blank-screenshot bug seen with swiftshader_indirect.
      '-gpu', this.options.gpu ?? 'host',
      '-no-boot-anim',
      '-no-audio',
      '-no-snapshot',
      ...(this.options.extraArgs ?? []),
    ];

    // eslint-disable-next-line no-console
    console.log(`[emulator] Starting ${avd} on ${serial} …`);
    const child = spawn(emulatorPath, args, {
      // Detached so a Ctrl-C in the terminal doesn't orphan a half-dead emulator.
      detached: true,
      stdio: ['ignore', logFd, logFd],
      env: { ...process.env, ANDROID_HOME: sdkRoot, ANDROID_SDK_ROOT: sdkRoot },
    });
    child.unref();
    // The child holds its own duplicate of the descriptor; close ours.
    fs.closeSync(logFd);
    this.startedByUs = true;

    try {
      await this.waitForBoot(serial, this.options.bootTimeout ?? 5 * 60_000);
    } catch (err) {
      throw new Error(
        `[emulator] ${avd} did not boot as ${serial} within the timeout. ` +
          `See ${this.logFile}. Original error: ${(err as Error).message}`,
      );
    }

    this.alignDeviceName(capabilities, serial);
    // eslint-disable-next-line no-console
    console.log(`[emulator] ${serial} booted.`);
  }

  async onComplete(): Promise<void> {
    if (!this.startedByUs || this.options.shutdown === false) return;
    try {
      await execFileAsync(this.adbPath, ['-s', this.serial, 'emu', 'kill'], { timeout: 30_000 });
      // `emu kill` returns immediately but the process takes ~15s to exit.
      // Wait so a following run doesn't race a dying emulator for the port.
      await this.waitForExit(this.serial, 60_000);
      // eslint-disable-next-line no-console
      console.log(`[emulator] Stopped ${this.serial}.`);
    } catch {
      // Nothing useful to do; the emulator may already be gone.
    }
  }

  private async waitForExit(serial: string, timeout: number): Promise<void> {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      const running = await this.runningEmulators();
      if (!running.some((e) => e.serial === serial)) return;
      await sleep(1_000);
    }
  }

  /** Find the SDK root and the two binaries we need. */
  private async resolveSdk(): Promise<{ sdkRoot: string; emulatorPath: string; adbPath: string }> {
    const candidates = [
      this.options.sdkRoot,
      process.env.ANDROID_HOME,
      process.env.ANDROID_SDK_ROOT,
    ].filter((v): v is string => Boolean(v));

    for (const root of candidates) {
      const emulatorPath = path.join(root, 'emulator', 'emulator');
      const adbPath = path.join(root, 'platform-tools', 'adb');
      if (fs.existsSync(emulatorPath) && fs.existsSync(adbPath)) {
        return { sdkRoot: root, emulatorPath, adbPath };
      }
    }

    // Last resort: an `emulator` on PATH (its adb usually sits next to it).
    const onPath = await which('emulator');
    if (onPath) {
      const root = path.dirname(path.dirname(onPath));
      const adbPath = (await which('adb')) ?? path.join(root, 'platform-tools', 'adb');
      if (fs.existsSync(adbPath)) return { sdkRoot: root, emulatorPath: onPath, adbPath };
    }

    throw new Error(
      '[emulator] Could not find the Android SDK. Set ANDROID_HOME or pass `sdkRoot` to this service.',
    );
  }

  private async runningEmulators(): Promise<{ serial: string; avd: string }[]> {
    const { stdout } = await execFileAsync(this.adbPath, ['devices']).catch(() => ({ stdout: '' }));
    const serials = stdout
      .split('\n')
      .map((l) => l.trim().split(/\s+/))
      .filter(([, state]) => state === 'device')
      .map(([serial]) => serial)
      .filter((serial) => serial.startsWith('emulator-'));

    const out: { serial: string; avd: string }[] = [];
    for (const serial of serials) {
      const { stdout: name } = await execFileAsync(this.adbPath, ['-s', serial, 'emu', 'avd', 'name']).catch(
        () => ({ stdout: '' }),
      );
      out.push({ serial, avd: name.trim() });
    }
    return out;
  }

  private async waitForBoot(serial: string, timeout: number): Promise<void> {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      try {
        const { stdout } = await execFileAsync(this.adbPath, ['-s', serial, 'shell', 'getprop', 'sys.boot_completed'], {
          timeout: 10_000,
        });
        if (stdout.trim() === '1') return;
      } catch {
        // adb may not see the device yet; keep polling.
      }
      await sleep(2_000);
    }
    throw new Error('boot timeout');
  }

  /**
   * Point the Android capability at the emulator that is actually running, so
   * the config doesn't need to know the adb serial up front.
   */
  private alignDeviceName(
    capabilities: AnyCapabilities,
    serial: string,
  ): void {
    const list: unknown[] = Array.isArray(capabilities) ? capabilities : [capabilities];
    for (const raw of list) {
      const cap = raw as Record<string, unknown>;
      const target = (cap?.alwaysMatch ?? cap) as Record<string, unknown> | undefined;
      if (!target || !String(target.platformName ?? '').toLowerCase().includes('android')) continue;
      const deviceName = target['appium:deviceName'];
      // Only override an AVD-style name or a missing one; leave explicit serials alone.
      if (deviceName === undefined || !String(deviceName).startsWith('emulator-')) {
        target['appium:deviceName'] = serial;
      }
    }
  }
}

function hasAndroidCapability(capabilities: AnyCapabilities): boolean {
  return JSON.stringify(capabilities ?? '').toLowerCase().includes('android');
}

async function firstAvd(emulatorPath: string): Promise<string | undefined> {
  try {
    const { stdout } = await execFileAsync(emulatorPath, ['-list-avds']);
    return stdout.split('\n').map((l) => l.trim()).filter(Boolean)[0];
  } catch {
    return undefined;
  }
}

async function which(cmd: string): Promise<string | undefined> {
  try {
    const { stdout } = await execFileAsync('which', [cmd]);
    return stdout.trim() || undefined;
  } catch {
    return undefined;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
