import type { Options } from '@wdio/types';
import { takeScreenshotOnFailure } from '../src/helpers/screenshots.ts';

/**
 * Settings identical for Android and iOS, built per platform.
 *
 * Android and iOS must not share a port or an output directory: running both
 * at once in two terminals is a supported use case, and anything shared turns
 * into `EADDRINUSE` or output from one run overwriting the other.
 *
 * A function rather than a shared object, so each platform gets its own Appium
 * port, results dir and Appium log. (Screenshots are not configured here: their
 * dir is derived from the live session in src/helpers/screenshots.ts.)
 */

export type Platform = 'android' | 'ios';

export interface PlatformSettings {
  platform: Platform;
  /** Appium server port. Must be unique per concurrent run. */
  appiumPort: number;
  /** Allure results dir for this platform. */
  resultsDir: string;
  /** Dir for this platform's `wdio-appium.log`. */
  logDir: string;
}

export function createSharedConfig(settings: PlatformSettings): Options.Testrunner {
  return {
    runner: 'local',

    // Appium server (started automatically by the appium service below).
    // Use 127.0.0.1 rather than "localhost": on macOS, "localhost" can resolve
    // to IPv6 ::1, while the runner connects to 127.0.0.1 — they must match.
    hostname: '127.0.0.1',
    // Must equal the appium service port below, or the runner connects to one
    // server while the service starts another.
    port: settings.appiumPort,
    path: '/',

    specs: ['../test/specs/**/*.spec.ts'],

    // Mobile devices are scarce: one spec at a time per device.
    maxInstances: 1,

    logLevel: 'info',
    waitforTimeout: 15_000, // implicit-style wait for element commands
    connectionRetryTimeout: 120_000,
    connectionRetryCount: 2,

    framework: 'mocha',
    mochaOpts: {
      ui: 'bdd',
      timeout: 120_000,
    },

    reporters: [
      'spec',
      [
        'allure',
        {
          outputDir: settings.resultsDir,
          // Log every Appium command as a step in the report. Great for
          // debugging, noisy for big suites. Set to true to keep only your steps.
          disableWebdriverStepsReporting: false,
          // Allure attaches any screenshot taken during a test (see screenshots.ts)
          disableWebdriverScreenshotsReporting: false,
          // Shown on the report's Environment widget
          reportedEnvironmentVars: {
            PLATFORM: settings.platform,
            NODE: process.version,
          },
        },
      ],
    ],

    // Capture a screenshot for every failed test. Allure attaches it automatically.
    afterTest: takeScreenshotOnFailure,

    services: [
      [
        'appium',
        {
          // Uses the `appium` installed in node_modules. The log filename is
          // fixed (wdio-appium.log), so a per-platform dir keeps runs apart.
          args: {
            address: '127.0.0.1',
            port: settings.appiumPort,
            relaxedSecurity: true,
          },
          logPath: settings.logDir,
        },
      ],
    ],
  };
}

/** Read a port from the environment, falling back to a per-platform default. */
export function appiumPort(fallback: number): number {
  const raw = process.env.APPIUM_PORT;
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 65_535) {
    throw new Error(`APPIUM_PORT="${raw}" is not a valid port number.`);
  }
  return parsed;
}
