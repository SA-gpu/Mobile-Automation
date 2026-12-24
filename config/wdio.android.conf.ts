import path from 'node:path';
import { appiumPort, createSharedConfig } from './wdio.shared.conf.ts';
import EmulatorLauncher from '../services/emulator/index.ts';
import { ensureMobileEnv } from './env.ts';

// Appium needs JAVA_HOME (for apksigner) and ANDROID_HOME (for adb/emulator).
// Resolve them from Homebrew if the caller hasn't exported them.
ensureMobileEnv();

const AVD = process.env.ANDROID_DEVICE ?? 'Pixel_7_API_34';

// 4723 by default. Override with APPIUM_PORT when running both platforms at
// once — though the two platform configs already use different ports.
const port = appiumPort(4723);

// Everything that writes to disk is per platform, so an Android and an iOS run
// in two terminals can't overwrite each other's results or logs. Screenshots are
// keyed off the live session, so they don't need configuring here.
const sharedConfig = createSharedConfig({
  platform: 'android',
  appiumPort: port,
  resultsDir: 'allure-results/android',
  logDir: 'logs/android',
});

export const config: WebdriverIO.Config = {
  ...sharedConfig,

  // Boots the AVD below before Appium starts, and stops it afterwards.
  // Reuses an emulator that is already running. Set KEEP_EMULATOR=1 to leave it up.
  // Passed as a class: WebdriverIO resolves string names as npm packages only.
  services: [
    ...(sharedConfig.services ?? []),
    [EmulatorLauncher, { avd: AVD, shutdown: process.env.KEEP_EMULATOR !== '1' }],
  ],

  capabilities: [
    {
      platformName: 'Android',
      'appium:automationName': 'UiAutomator2',
      // Often a serial like `emulator-5554`. The emulator service rewrites this
      // to the serial of the emulator it actually started or reused.
      'appium:deviceName': process.env.ANDROID_DEVICE ?? AVD,
      'appium:platformVersion': process.env.ANDROID_VERSION ?? '14',
      'appium:app': path.resolve(process.env.ANDROID_APP ?? './apps/android.apk'),
      'appium:autoGrantPermissions': true,
      'appium:newCommandTimeout': 240,
    },
  ],
};
