import path from 'node:path';
import { appiumPort, createSharedConfig } from './wdio.shared.conf.ts';
import SimulatorService from '../services/simulator/index.ts';
import { ensureMobileEnv } from './env.ts';

// Resolves DEVELOPER_DIR/JAVA_HOME/ANDROID_HOME from Homebrew when not
// exported. iOS needs Xcode rather than the JDK, but this keeps both configs
// consistent.
ensureMobileEnv();

// 4724, not 4723: Android uses 4723, so both platforms can run at the same time
// in two terminals. Override with APPIUM_PORT if 4724 is taken.
const port = appiumPort(4724);

const sharedConfig = createSharedConfig({
  platform: 'ios',
  appiumPort: port,
  resultsDir: 'allure-results/ios',
  logDir: 'logs/ios',
});

export const config: WebdriverIO.Config = {
  ...sharedConfig,

  // Shuts the simulator down after the run, if this run booted it.
  // Reuses one that is already booted. Set KEEP_SIMULATOR=1 to leave it up.
  // Passed as a class: WebdriverIO resolves string names as npm packages only.
  services: [
    ...(sharedConfig.services ?? []),
    [SimulatorService, { shutdown: process.env.KEEP_SIMULATOR !== '1' }],
  ],

  capabilities: [
    {
      platformName: 'iOS',
      'appium:automationName': 'XCUITest',
      'appium:deviceName': process.env.IOS_DEVICE ?? 'iPhone 17',
      // The runtime the simulator actually has; override with IOS_VERSION.
      'appium:platformVersion': process.env.IOS_VERSION ?? '27.3',
      // Simulator builds are a .app folder (or zipped); real devices need a signed .ipa
      'appium:app': path.resolve(process.env.IOS_APP ?? './apps/ios.app'),
      'appium:newCommandTimeout': 240,
      'appium:wdaLaunchTimeout': 120_000,
    },
  ],
};
