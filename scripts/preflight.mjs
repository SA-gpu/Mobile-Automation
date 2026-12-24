#!/usr/bin/env node
// Appium fails late and confusingly when the environment is wrong: it starts the
// emulator first, then dies with ECONNREFUSED (Node) or "Cannot verify the
// signature of ...apk" (no JDK). Catch the common causes up front.
//
// Uses the same resolver as the wdio configs (config/env.ts), so what this
// checks is exactly what the run will use.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ensureMobileEnv } from '../config/env.ts';

const problems = [];

// 1. Node. Appium 4 refuses to start on unsupported versions.
//    Keep in sync with appium's `engines.node` in package.json.
const REQUIRED = '^22.22.2 || ^24.15.0 || >=26.0.0';
const current = process.versions.node;

// Minimal semver check for the shapes above, so this script has no dependencies.
function satisfies(version, range) {
  const [major, minor, patch] = version.split('.').map(Number);
  return range.split('||').some((clause) => {
    const c = clause.trim();
    const caret = c.match(/^\^(\d+)\.(\d+)\.(\d+)$/);
    if (caret) {
      const [, ma, mi, pa] = caret.map(Number);
      if (major !== ma) return false;
      return minor > mi || (minor === mi && patch >= pa);
    }
    const gte = c.match(/^>=(\d+)\.(\d+)\.(\d+)$/);
    if (gte) {
      const [, ma, mi, pa] = gte.map(Number);
      return major > ma || (major === ma && (minor > mi || (minor === mi && patch >= pa)));
    }
    return false;
  });
}

if (!satisfies(current, REQUIRED)) {
  problems.push(
    `Node ${current} at ${process.execPath} is not supported.\n` +
      `  Need ${REQUIRED}; Appium will refuse to start.\n` +
      `  Fix: nvm use 26   (a Homebrew node at /opt/homebrew/bin can shadow nvm)`,
  );
}

// 2. Environment. Resolve the same way the configs will. Strict: a JAVA_HOME the
//    caller set that doesn't work is reported, not silently replaced.
//
// The JDK is only needed for Android (apksigner). iOS uses Xcode's toolchain.
// package.json passes the platform: `preflight --android` / `preflight --ios`.
const platform = process.argv.find((a) => a === '--android' || a === '--ios');
const isAndroidRun = platform === '--android';

ensureMobileEnv({ strict: true });

const javaHome = process.env.JAVA_HOME;
if (javaHome) {
  // A wrong JAVA_HOME is worth reporting on any platform.
  const javac = path.join(javaHome, 'bin', 'javac');
  try {
    execFileSync(javac, ['-version'], { stdio: 'ignore', timeout: 10_000 });
  } catch {
    problems.push(`JAVA_HOME=${javaHome}, but ${javac} does not run.`);
  }
} else if (isAndroidRun) {
  problems.push(
    `No JDK found (JAVA_HOME is unset).\n` +
      `  Appium runs apksigner for Android, so it needs one; without it session\n` +
      `  creation fails with "Cannot verify the signature of ...apk".\n` +
      `  Fix: brew install openjdk@17 && export JAVA_HOME=$(brew --prefix openjdk@17)`,
  );
}

if (isAndroidRun && !process.env.ANDROID_HOME && !process.env.ANDROID_SDK_ROOT) {
  problems.push(
    `No Android SDK found (ANDROID_HOME is unset).\n` +
      `  Fix: export ANDROID_HOME=/opt/homebrew/share/android-commandlinetools`,
  );
}

// 3. iOS needs the Xcode toolchain (simctl, xcodebuild), which is separate from
//    the JDK and from Command Line Tools alone. ensureMobileEnv() above sets
//    DEVELOPER_DIR when full Xcode exists but xcode-select points at CLT.
if (platform === '--ios') {
  try {
    const out = execFileSync('xcrun', ['simctl', 'list', 'devices', 'available', '--json'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 20_000,
    });
    const runtimes = Object.values(JSON.parse(out).devices);
    if (!runtimes.some((list) => list.length > 0)) {
      problems.push(
        `No iOS simulators are available.\n` +
          `  Fix: Xcode → Settings → Components, download an iOS simulator runtime.`,
      );
    }
  } catch {
    problems.push(
      `iOS needs Xcode: \`xcrun simctl\` failed.\n` +
        `  Command Line Tools alone aren't enough. Fix: install Xcode from the App Store.`,
    );
  }
}

// Keep package.json's declared range honest about what this checks.
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const declared = pkg.engines?.node;
if (declared && declared !== REQUIRED) {
  problems.push(`package.json engines.node is "${declared}" but preflight checks "${REQUIRED}". Update both.`);
}

if (problems.length > 0) {
  console.error(`\npreflight failed:\n\n${problems.map((p) => `• ${p}`).join('\n\n')}\n`);
  process.exit(1);
}

// eslint-disable-next-line no-console
console.log(
  `preflight ok (${platform?.slice(2) ?? 'generic'}): node ${current}` +
    `${javaHome ? `, JAVA_HOME ${javaHome}` : ''}` +
    `${process.env.DEVELOPER_DIR ? `, DEVELOPER_DIR ${process.env.DEVELOPER_DIR}` : ''}` +
    `${process.env.ANDROID_HOME ? `, ANDROID_HOME ${process.env.ANDROID_HOME}` : ''}`,
);
