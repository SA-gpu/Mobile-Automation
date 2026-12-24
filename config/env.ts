import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

/**
 * Appium and xcrun need two environments that a fresh terminal usually doesn't have:
 *
 *  - DEVELOPER_DIR — which Xcode to use. If full Xcode is installed but
 *                   `xcode-select` still points at Command Line Tools (switching
 *                   it needs sudo), setting this is enough for xcrun/xcodebuild.
 *  - JAVA_HOME    — Appium runs `apksigner` from build-tools, which is a Java
 *                   program. Without it, Android session creation fails with
 *                   "Cannot verify the signature of ...apk".
 *  - ANDROID_HOME — where adb, emulator and build-tools live.
 *
 * This resolves them before the config is used, so `npm run test:android` /
 * `test:ios` work without the caller exporting anything. An explicit value
 * always wins.
 */

function isJdk(prefix: string | undefined): prefix is string {
  return typeof prefix === 'string' && fs.existsSync(path.join(prefix, 'bin', 'java'));
}

function brewPrefix(formula: string): string | undefined {
  try {
    return execFileSync('brew', ['--prefix', formula], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5_000,
    }).trim() || undefined;
  } catch {
    return undefined;
  }
}

function findJdk(): string | undefined {
  if (isJdk(process.env.JAVA_HOME)) return process.env.JAVA_HOME;

  const candidates = [
    brewPrefix('openjdk'),
    brewPrefix('openjdk@21'),
    brewPrefix('openjdk@17'),
    '/opt/homebrew/opt/openjdk@17',
    '/opt/homebrew/opt/openjdk',
  ].filter((v): v is string => Boolean(v));

  // macOS helper: works when a JDK is registered with the system.
  try {
    const fromJavaHome = execFileSync('/usr/libexec/java_home', [], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5_000,
    }).trim();
    if (fromJavaHome) candidates.push(fromJavaHome);
  } catch {
    // No registered JDK; the brew candidates above are the usual case.
  }

  return candidates.find(isJdk);
}

function findAndroidSdk(): string | undefined {
  const fromEnv = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv;

  const candidates = [
    '/opt/homebrew/share/android-commandlinetools',
    path.join(process.env.HOME ?? '', 'Library/Android/sdk'),
  ];
  return candidates.find((p) => p && fs.existsSync(path.join(p, 'platform-tools')));
}

/** A developer dir is "full Xcode" when xcodebuild lives inside it. */
function isFullXcode(developerDir: string): boolean {
  return fs.existsSync(path.join(developerDir, 'usr', 'bin', 'xcodebuild'));
}

/** Where `xcode-select -p` currently points (usually Command Line Tools). */
function selectedDeveloperDir(): string | undefined {
  try {
    return execFileSync('xcode-select', ['-p'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5_000,
    }).trim();
  } catch {
    return undefined;
  }
}

/**
 * Set DEVELOPER_DIR / JAVA_HOME / ANDROID_HOME when they are missing. Call once,
 * at config load.
 *
 * An explicit value the caller set is never overwritten. With `strict`, a
 * broken explicit value is left in place (and reported) instead of being
 * replaced, so a typo surfaces as an error rather than being silently ignored.
 */
export const FULL_XCODE_DEVELOPER_DIR = '/Applications/Xcode.app/Contents/Developer';

export function ensureMobileEnv({ strict = false }: { strict?: boolean } = {}): void {
  // Xcode: only fill in when full Xcode exists but xcode-select points elsewhere
  // (switching it needs sudo; DEVELOPER_DIR is the non-root equivalent).
  if (!process.env.DEVELOPER_DIR && isFullXcode(FULL_XCODE_DEVELOPER_DIR)) {
    const selected = selectedDeveloperDir();
    if (selected !== FULL_XCODE_DEVELOPER_DIR) {
      process.env.DEVELOPER_DIR = FULL_XCODE_DEVELOPER_DIR;
    }
  }

  if (!isJdk(process.env.JAVA_HOME)) {
    if (process.env.JAVA_HOME && strict) {
      // Leave the broken value for the preflight check to report.
    } else {
      const jdk = findJdk();
      if (jdk) process.env.JAVA_HOME = jdk;
    }
  }

  if (!process.env.ANDROID_HOME && !process.env.ANDROID_SDK_ROOT) {
    const sdk = findAndroidSdk();
    if (sdk) process.env.ANDROID_HOME = sdk;
  }
}
