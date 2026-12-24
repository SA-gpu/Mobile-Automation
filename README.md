# Mobile Automation Boilerplate (WebdriverIO + Appium + TypeScript)

One test codebase, two platforms: Android and iOS.

- [Architecture](#architecture)
- [Project layout](#project-layout)
- [First-time setup: point it at your app](#first-time-setup-point-it-at-your-app)
- [Prerequisites](#prerequisites)
- [Running the tests](#running-the-tests)
- [Running Android and iOS at the same time](#running-android-and-ios-at-the-same-time)
- [Writing tests](#writing-tests)
- [Emulator lifecycle: start and stop (Android)](#emulator-lifecycle-start-and-stop-android)
- [Simulator lifecycle: start and stop (iOS)](#simulator-lifecycle-start-and-stop-ios)
- [Gestures](#gestures)
- [Screenshots on failure](#screenshots-on-failure)
- [Allure report](#allure-report)
- [CI on GitHub Actions](#ci-on-github-actions)
- [Troubleshooting](#troubleshooting)

## Architecture

```
 test (Mocha, TS)      WebdriverIO        Appium server        driver           device
 test/specs/*.ts  ──►  client        ──►  :4723 (Android)  ──►  UiAutomator2 ──► Android emulator/phone
                       (W3C WebDriver)   :4724 (iOS)            XCUITest     ──► iOS simulator/phone
```

Each platform runs its own Appium server on its own port, so the two can run
side by side in separate terminals.

1. A test calls something like `$('~Login').click()`.
2. WebdriverIO turns that into a W3C WebDriver HTTP request.
3. The Appium server (a Node process) routes it to a platform driver:
   - **UiAutomator2** (Android) runs an instrumentation server on the device that
     uses Google's UiAutomator to find and act on elements.
   - **XCUITest** (iOS) builds and launches *WebDriverAgent*, an XCUITest runner
     on the device that exposes the UI over HTTP.
4. The result travels back up the same chain.

Two services wrap the run so a single command does everything:

| Service | When | What it does |
|---|---|---|
| `services/emulator` | `onPrepare`, Android only | Boots the AVD (or reuses a running one), rewrites `deviceName` to its serial, shuts it down in `onComplete` |
| `services/simulator` | `onPrepare`, iOS only | Shuts the simulator down in `onComplete` if this run booted it; leaves an already-booted one alone |
| `@wdio/appium-service` | `onPrepare` | Starts and stops the Appium server on the platform's port (4723 Android, 4724 iOS) |

All three run from the launcher lifecycle. The Appium service starts its server
first; the device services then boot or reuse the device before the worker
creates the Appium session. Appium does not require the device to be connected
when its server starts.

## Project layout

| Path | Purpose |
|---|---|
| `config/wdio.shared.conf.ts` | `createSharedConfig()` — builds the shared settings per platform: Appium port, Allure results dir, Appium log dir (the screenshot dir is derived from the live session in `src/helpers/screenshots.ts`) |
| `config/wdio.android.conf.ts` / `wdio.ios.conf.ts` | Per-platform capabilities (device, app, driver) and the platform's service list |
| `config/env.ts` | Resolves `DEVELOPER_DIR`, `JAVA_HOME`, and `ANDROID_HOME` when they aren't exported |
| `services/emulator/index.ts` | Launcher service that boots/stops the Android emulator |
| `services/simulator/index.ts` | Launcher service that shuts the iOS simulator down after the run |
| `src/pages/` | Page Object Model. `BasePage` handles per-platform locators and exposes `this.gestures` / `this.find` / `this.tap` / `this.type` / `this.textOf` |
| `src/helpers/gestures.ts` | Swipe, scroll, tap, long-press, drag, pinch/zoom, pull-to-refresh, back |
| `src/helpers/screenshots.ts` | Saves a PNG for every failed test (`afterTest` hook) |
| `test/specs/` | The tests. They contain no platform logic |
| `scripts/preflight.mjs` | Checks Node, JDK, Android SDK (and Xcode for iOS) before a run |
| `scripts/allure.sh` | Runs the Allure CLI with a resolvable JDK |
| `apps/` | Your `.apk` / `.app` (git-ignored) |
| `logs/`, `screenshots/`, `allure-results/`, `allure-report/` | Run output (git-ignored). `logs/`, `screenshots/` and `allure-results/` have `android/` and `ios/` subdirs |

## First-time setup: point it at your app

The framework ships pointed at the WebdriverIO demo app so `npm run test:android`
and `npm run test:ios` work immediately. To use your own app, three things:

**1. Put the app in `apps/`** (git-ignored):

```
apps/android.apk        # Android
apps/ios.app            # iOS simulator build (a .app bundle)
```

Or keep builds elsewhere and point at them:

```bash
ANDROID_APP=/path/to/my.apk npm run test:android
IOS_APP=/path/to/my.app      npm run test:ios
```

For iOS you need a **simulator** build (`.app`), built for the simulator's
architecture — a device build won't install. `xcodebuild -sdk iphonesimulator`
produces one. Physical devices need a signed `.ipa` instead.

**2. Set the device, if the defaults don't match:**

```bash
# Android: the AVD you created
ANDROID_DEVICE=Pixel_8_API_35 ANDROID_VERSION=15 npm run test:android

# iOS: a simulator you actually have (xcrun simctl list devices available)
IOS_DEVICE="iPhone 17" IOS_VERSION="27.3" npm run test:ios
```

The defaults live at the top of [config/wdio.android.conf.ts](config/wdio.android.conf.ts)
and [config/wdio.ios.conf.ts](config/wdio.ios.conf.ts); change them there to make
your values the default.

**3. Replace the sample page object and test.** `src/pages/LoginPage.ts` and
`test/specs/login.spec.ts` target the demo app. Write your own page object
against your app's accessibility ids (see [Writing tests](#writing-tests)) and
delete the sample spec.

Two things to ask your app developers for, because they make everything else
easier:

- **Accessibility ids on interactive elements** — one locator (`~name`) that
  works on both platforms.
- **The bundle/package id** — useful for launching and for `appium:bundleId` /
  `appium:appPackage` if you'd rather install the app separately from the test run.

You don't need to change anything else: the port, report, and log wiring is
per-platform and already set up.

## Prerequisites

### Node

Appium 4 requires Node `^22.22.2 || ^24.15.0 || >=26.0.0`; the project declares
the same range in `package.json` → `engines`. `npm run preflight` fails with a
clear message on any other version. On macOS, a Homebrew Node at
`/opt/homebrew/bin` can shadow nvm if it comes first on `PATH` — check `node -v`.

### Android

```bash
brew install openjdk@17                          # JDK for apksigner
brew install --cask android-commandlinetools     # SDK root: /opt/homebrew/share/android-commandlinetools
export ANDROID_HOME=/opt/homebrew/share/android-commandlinetools
sdkmanager --licenses
sdkmanager "platform-tools" "emulator" "platforms;android-34" \
           "system-images;android-34;google_apis;arm64-v8a" "build-tools;34.0.0"
```

Then create an AVD once: Android Studio's Device Manager, or
`avdmanager create avd -n Pixel_7_API_34 -k "system-images;android-34;google_apis;arm64-v8a"`.

You don't need to export `JAVA_HOME` or `ANDROID_HOME`: `config/env.ts` finds
them for you — the Android SDK from Homebrew
(`/opt/homebrew/share/android-commandlinetools`) or a standard Android Studio
install (`~/Library/Android/sdk`), and the JDK from Homebrew (`openjdk`,
`openjdk@21`, `openjdk@17`) or `/usr/libexec/java_home`. An explicit value
(including `ANDROID_SDK_ROOT`) always wins.

### iOS

Full **Xcode** from the App Store, not just Command Line Tools, plus an installed
simulator runtime. Check available devices and runtimes with:

```bash
xcrun simctl list devices available
xcodebuild -version
```

`config/env.ts` points `DEVELOPER_DIR` at
`/Applications/Xcode.app/Contents/Developer` when `xcode-select` still points at
Command Line Tools. This is the non-root equivalent of
`sudo xcode-select -s /Applications/Xcode.app` — without sudo, and only for the
current process. Set `DEVELOPER_DIR` yourself to override it.

The iOS configuration uses **XCUITest** and WebDriverAgent (WDA). On a simulator,
Appium installs and launches the `.app` bundle. Physical-device runs require a
properly signed `.ipa`, provisioning, a trusted device, and WDA signing
configuration; this boilerplate does not automate Apple code signing.

The first iOS run can take several minutes because WDA is built and launched.
Later runs normally reuse the cached WDA build. The simulator is shut down when
the run finishes (see [Simulator lifecycle: start and stop](#simulator-lifecycle-start-and-stop-ios));
set `KEEP_SIMULATOR=1` to keep it open.

### Appium drivers

```bash
npm install
npm run appium:drivers        # uiautomator2 + xcuitest
```

Optional health check, `npm run appium:doctor`. It reads the environment directly
and doesn't use `config/env.ts`, so export the two variables first:

```bash
export ANDROID_HOME=/opt/homebrew/share/android-commandlinetools
export JAVA_HOME=$(brew --prefix openjdk@17)
npm run appium:doctor
```

It also flags `ffmpeg` and GStreamer as optional; they're only needed for screen
recording, not for running tests.

## Running the tests

```bash
npm run test:android          # preflight → clean android output → boot emulator → run → stop emulator
npm run test:ios              # preflight → clean ios output → run → shut simulator down
npm run test:android:smoke    # only tests tagged @smoke
npm run test:ios:smoke        # only tests tagged @smoke on iOS
npm run typecheck             # tsc --noEmit
npm run preflight             # check the environment only, without running tests

npm run clean:reports         # wipe allure-results, allure-report, screenshots
npm run clean:reports:android # wipe android output only (results, screenshots, logs)
npm run clean:reports:ios     # wipe ios output only (results, screenshots, logs)
```

Any failing test exits non-zero. `preflight` consumes `--android` / `--ios` to
decide what to check; the test scripts pass it for you.

Each platform cleans and writes only its own output (`allure-results/android`,
`screenshots/android`, `logs/android`, and the iOS equivalents), so running one
platform never deletes the other's results.

### Environment overrides

| Variable | Default | Meaning |
|---|---|---|
| `ANDROID_DEVICE` | `Pixel_7_API_34` | AVD name |
| `ANDROID_VERSION` | `14` | Reported to Appium |
| `ANDROID_APP` | `apps/android.apk` | Path to the APK |
| `IOS_DEVICE` | `iPhone 17` | Simulator name |
| `IOS_VERSION` | `27.3` | Simulator runtime |
| `IOS_APP` | `apps/ios.app` | `.app` (simulator) or signed `.ipa` (device) |
| `APPIUM_PORT` | `4723` Android / `4724` iOS | Override the Appium server port |
| `KEEP_EMULATOR` | unset | `1` leaves the emulator running after the tests |
| `KEEP_SIMULATOR` | unset | `1` leaves the iOS simulator running after the tests |
| `JAVA_HOME`, `ANDROID_HOME`, `DEVELOPER_DIR` | auto-detected | Override the resolver |

Defaults track the simulator Xcode ships with here. List what you actually have
with `xcrun simctl list devices available` and set `IOS_DEVICE` /
`IOS_VERSION` to match — Appium fails to find a device name that doesn't exist.

The sample test targets the open-source WebdriverIO
[native-demo-app](https://github.com/webdriverio/native-demo-app); download its
release builds into `apps/` to try it. The release assets are versioned, so
either rename them to the defaults or point the variables at them: rename the
APK to `apps/android.apk`, and unzip the iOS simulator `.zip` so the bundle
inside ends up as `apps/ios.app`. The same `Login @smoke` test runs on both
platforms, so `test:android:smoke` and `test:ios:smoke` are useful quick checks.

## Running Android and iOS at the same time

Two terminals, no coordination needed:

```bash
# terminal 1
npm run test:android

# terminal 2
npm run test:ios
```

This works because each platform has its own Appium server, port, results dir
and log. Before this, both defaulted to port 4723 and the second run failed with:

```
listen EADDRINUSE: address already in use 127.0.0.1:4723
Unable to connect to "http://127.0.0.1:4723/"
```

If 4723 or 4724 is taken by something else, give one run a different port:

```bash
APPIUM_PORT=4750 npm run test:ios
```

`APPIUM_PORT` overrides both the Appium server port and the port the runner
connects to, so they stay in step.

After both finish, one report covers both runs:

```bash
npm run report                 # reads allure-results/android and allure-results/ios
```

## Writing tests

A page object owns locators; a test only describes behaviour.

```ts
// src/pages/LoginPage.ts — extends BasePage
export class LoginPage extends BasePage {
  private readonly emailInput = '~input-email';
  async login(email: string, password: string) {
    await this.type(this.emailInput, email);
    // ...
  }
}
```

```ts
// test/specs/login.spec.ts
describe('Login @smoke', () => {
  const loginPage = new LoginPage();
  it('logs in with valid credentials', async () => {
    await loginPage.open();
    await loginPage.login('test@example.com', 'Password123!');
    await expect(await loginPage.successAlertText()).toContain('Success');
  });
});
```

`@smoke` in the suite title is what `--mochaOpts.grep @smoke` selects.

Timeouts are configurable and worth knowing when a test fails for no visible
reason: each test aborts after 2 minutes (`mochaOpts.timeout` in
`config/wdio.shared.conf.ts`), element waits use `waitforTimeout` (15s — the
`still not displayed after 15000ms` error), and an idle Appium session is
dropped after `newCommandTimeout` (240s, in each platform config). Raise them
there if a test legitimately runs longer.

### Locator strategy

- `~name` (accessibility id) maps to Android `content-desc` and iOS
  `accessibilityIdentifier`. It's the only locator that works unchanged on both,
  so ask developers to add them. Prefer it everywhere.
- When it genuinely differs per platform, use `PlatformLocator { android, ios }`
  in a page object; `BasePage.pick()` selects the right one.
- XPath is the slowest and most brittle; use it as a last resort.
- Use **Appium Inspector** to inspect a running app's element tree.

### npm install scripts

npm 11 blocks dependency install scripts until reviewed; decisions live in
`package.json` → `allowScripts`. `esbuild` (for `tsx`) and `fsevents` are
allowed; `geckodriver` and `edgedriver` are browser drivers pulled in by
`@wdio/utils` and are denied since this project never uses them. Review with
`npm install-scripts ls`.

## Emulator lifecycle: start and stop (Android)

`services/emulator/index.ts` owns both halves of the AVD lifecycle: it boots the
emulator before Appium creates a session and kills it after the last test.

There is no published WebdriverIO emulator service. UiAutomator2's
`appium:avd` capability *can* launch an AVD (`appium:avdArgs`,
`appium:avdLaunchTimeout`, `appium:avdEnv`) and even reuses a running one, but
this project uses its own service instead, because that gives control over the
launch flags (`-gpu host`, `-no-snapshot`), a detached process with its own log,
explicit reuse detection, the `deviceName` rewrite, and a guaranteed shutdown on
exit — including when the run fails before a session is ever created.

It's a launcher-only service: every hook runs in the launcher process, before
and after the workers; workers only construct an inert instance. `wdio.android.conf.ts`
registers it by passing the class, since WebdriverIO resolves string service
names as npm packages only. Service `onPrepare` hooks run **concurrently** —
WebdriverIO awaits them with `Promise.all` — so config order does not sequence
them; Appium's spawn usually appears first in the log simply because it starts a
process immediately, while the emulator service has to query `adb` first.
`shouldRun` and `onPrepare` both return early when the capabilities aren't
Android, so pointing this config at an iOS capability does nothing.

**Start — `onPrepare`**

1. Resolves the SDK: the `sdkRoot` option, then `ANDROID_HOME`, then
   `ANDROID_SDK_ROOT`, then an `emulator`/`adb` on PATH. Errors if none of them
   contains both binaries.
2. Picks the AVD: the `avd` option (set from `ANDROID_DEVICE` in the config), or
   the first one `emulator -list-avds` reports.
3. Checks for one already running: `adb devices`, filtered to `emulator-*` in
   state `device`, each asked its AVD name via `adb -s <serial> emu avd name`.
   If any is up it **reuses** that emulator (the matching AVD, else the first),
   points `appium:deviceName` at that emulator's serial (step 6), and returns —
   nothing is launched.
4. Otherwise spawns `emulator -avd … -port 5554 -gpu host -no-boot-anim -no-audio -no-snapshot`
   **detached**, with stdout and stderr appended to `logs/emulator.log`. Detached
   so a Ctrl-C in your terminal doesn't leave a half-dead emulator behind.
   `-gpu host` is the default because `swiftshader_indirect` produced blank
   screenshots through Appium.
5. Polls `adb shell getprop sys.boot_completed` every 2s until it reads `1`.
   Default timeout is 5 minutes (`bootTimeout`), because a cold boot of a fresh
   AVD is slow; on timeout it throws with a pointer to the log file.
6. Rewrites `appium:deviceName` on every Android capability to the serial of the
   emulator it started or reused — `emulator-5554` for a fresh boot, the reused
   emulator's own serial otherwise — so the config names only the AVD. A value
   that already starts with `emulator-` is left alone; anything else, including a
   missing value or a physical-device serial, is replaced.

**Stop — `onComplete`**

- Only acts if this service started the emulator. One it reused is left running.
- Runs `adb -s <serial> emu kill`, then polls `adb devices` until that serial is
  gone (up to 60s). `emu kill` returns immediately but the process takes ~15s to
  exit, and waiting means the next run doesn't race a dying emulator for port
  5554.
- Skipped entirely when `shutdown: false`, which is what `KEEP_EMULATOR=1` sets in
  `wdio.android.conf.ts`.

Options: `{ avd, sdkRoot, port, gpu, bootTimeout, shutdown, extraArgs }`.

## Simulator lifecycle: start and stop (iOS)

The two halves belong to different owners here, which is why this section reads
differently from the Android one. `services/simulator/index.ts` does **not** boot
the simulator — Appium's XCUITest driver does, as part of creating the session —
so the service only observes the start and performs the stop.

It's a launcher-only service, registered in `wdio.ios.conf.ts` by passing the
class, with `shouldRun` and `onPrepare` both returning early unless the
capabilities are iOS.

**Start — Appium, watched by the service**

XCUITest boots the simulator named by `appium:deviceName` / `appium:platformVersion`
(reusing it if it's already booted) and installs the app. There's nothing to
launch: `simctl` has no console-port equivalent, and the driver chooses the
device itself. So the service's `onPrepare` only records what the run will touch:

1. Reads `appium:deviceName` and `appium:platformVersion` from the iOS
   capabilities; the `deviceName` / `platformVersion` options override them.
2. Lists devices with `xcrun simctl list devices available --json`, attaching the
   runtime from the group key because devices don't carry it themselves.
3. Records the UDIDs that are already `Booted` — the "leave these alone" set —
   and logs which device this run will use, matched by name first and then by
   runtime key (`…SimRuntime.iOS-27-3`).
4. If the target can't be identified up front, `onComplete` falls back to
   matching by name.

**Stop — `onComplete`**

- No-op when `shutdown: false` (what `KEEP_SIMULATOR=1` sets) or when Appium
  never booted anything (target isn't `Booted`, e.g. the run failed before
  session creation).
- Leaves the simulator running if it was in the pre-booted set: one you started
  yourself is untouched, the same reuse rule the emulator service follows.
- Otherwise `xcrun simctl shutdown <udid>`, then polls `simctl list` until that
  UDID is no longer `Booted` (30s ceiling).

Why the asymmetry: for Android this project starts the emulator itself, before
the Appium session, rather than handing it to Appium's `appium:avd` capability —
that way it owns the launch flags, the log file, reuse detection, the serial
rewrite and the shutdown, so one service covers both halves. The iOS simulator
is booted by XCUITest as part of session creation and left up afterwards, so
only the cleanup needs an owner here.

Options: `{ deviceName, platformVersion, shutdown }`.

Code signing, provisioning and other physical-device concerns are out of scope:
this service only manages simulators, not devices.

## Gestures

`src/helpers/gestures.ts` wraps WebdriverIO's native mobile commands, which map
onto Appium driver gestures on both UiAutomator2 and XCUITest. Use them from a
page object via `this.gestures`, or import `gestures` directly.

```ts
await this.gestures.scrollTo($('~button-SUBMIT'));   // preferred: stop when visible
await this.gestures.swipe('up', 0.6);                // raw screen swipe
await this.gestures.swipeIn($('~list'), 'down');     // swipe inside a container
await this.gestures.pullToRefresh();
await this.gestures.longPress($('~card'), 2000);
await this.gestures.dragTo($('~item'), $('~trash'));
await this.gestures.pinch($('~map'), 0.5);
await this.gestures.goBack();                        // Android back key / iOS edge swipe
```

Prefer `scrollTo` over coordinate swipes; raw swipes are distance-based and
flaky across screen sizes.

## Screenshots on failure

`afterTest: takeScreenshotOnFailure` in `wdio.shared.conf.ts` writes
`screenshots/<platform>/<spec>__<test>__<timestamp>.png` whenever a test fails,
so an Android and an iOS failure never land in the same file. `<spec>` is the
spec's **full absolute path**, with every run of characters outside `[a-z0-9.-]`
replaced by `_` and the result truncated to 80 characters — so in a deep
checkout the spec's own filename can be cut off. `<test>` is the test title
sanitized the same way, and `<timestamp>` is `Date.now()` in milliseconds.
Allure attaches the same screenshot to the report automatically. The hook never
throws, so a failed capture can't hide the real test failure.

## Allure report

```bash
npm run test:android   # writes allure-results/android/
npm run test:ios       # writes allure-results/ios/
npm run report         # merge both, generate allure-report/, open a preview
```

| Script | Does |
|---|---|
| `npm run report` | generate + serve (use this) |
| `npm run report:open` | regenerate, then serve |
| `npm run report:generate` | write `allure-report/` only |

`report:generate` passes both platform dirs and Allure merges them, so one
report covers every run — the Environment widget shows `PLATFORM: android, ios`.
Allure does **not** look inside subdirectories, so the merge only happens because
both paths are passed explicitly; a new platform needs adding to that script.

Allure is a Java program, so it needs a JDK even just to open a report.
`scripts/allure.sh` finds one (`$JAVA_HOME`, then Homebrew `openjdk`, then
`/usr/libexec/java_home`) rather than relying on macOS's `/usr/bin/java` stub.

The preview starts on a random port shown in the output and blocks until
Ctrl+C. For a fixed port, pass the flag through npm's `--` separator:

```bash
npm run report -- --port 4040
```

`./scripts/allure.sh open allure-report --port 4040` works too. Note that
`allure open` serves a *generated* report, not raw results.

## CI on GitHub Actions

`.github/workflows/mobile-tests.yml` runs the suite on GitHub-hosted runners —
Android on `ubuntu-latest` (a KVM-accelerated emulator), iOS on `macos-latest`
(a real Xcode and simulator) — then builds one Allure report from the results.

It is **manual only** (`workflow_dispatch`). On a public repo, a `pull_request`
trigger would run a stranger's code on your runners, so it isn't wired up.

**Android is the default; iOS is opt-in.** The iOS job needs a macOS runner, and
on this repo the `macos-15`, `macos-26` and `macos-26-arm64` labels were each
queued 15+ minutes without ever being assigned one. A default run must not wait
on a runner that may never arrive, so iOS only runs when you ask for it. Until a
macOS runner is reliably available, run iOS locally with `npm run test:ios`.

```bash
gh workflow run mobile-tests.yml                        # Android only (default)
gh workflow run mobile-tests.yml -f platform=ios        # iOS only (opt-in)
gh workflow run mobile-tests.yml -f platform=both       # both (opt-in)
gh workflow run mobile-tests.yml -f publish_pages=true  # also publish to Pages
```

Or run it from the **Actions** tab → *Mobile tests* → **Run workflow**.

| Input | Default | Meaning |
|---|---|---|
| `platform` | `android` | `android`, `ios` or `both`. iOS needs a macOS runner |
| `publish_pages` | `false` | Also deploy the merged report to GitHub Pages |

**Where the results are.** Every run attaches downloadable artifacts:
`allure-report` (the generated HTML report — open its `index.html`), the raw
`allure-results-android` / `-ios`, and `diagnostics-*` (logs, screenshots, the
emulator log, WDA logs).

**Publishing the report to Pages** is opt-in per run. A Pages site only becomes
reachable once it has been enabled **once** for the repo (Settings → Pages →
Source: *GitHub Actions*). The first run with `publish_pages=true` is what
enables it if you pick that in Settings; until then the deploy step fails while
the artifact is still available.

How the CI run differs from a local one, and why:

- **The demo app is downloaded and checksum-verified** per run (`apps/` is
  git-ignored and the binaries are too big for the repo). `DEMO_APP_TAG` and the
  two `*_SHA256` values in the workflow pin the release.
- **The emulator is booted by the workflow, not by `services/emulator`.** On a
  cold runner the first boot can outlive Appium's 20s device wait, so the
  workflow starts the AVD and lets the service *reuse* it. The service then
  leaves it running, and a final step stops it.
- **The simulator is discovered, not hardcoded.** Simulator names change with
  each Xcode release, so the workflow picks the newest available iOS runtime and
  the first available iPhone on it, then sets `IOS_DEVICE` / `IOS_VERSION`.
- **`package-lock.json` is not committed**, so there is no npm cache to restore;
  `npm install` resolves fresh each run. If CI ever pulls a version that breaks,
  commit a lockfile built against public npm and switch `npm install` to
  `npm ci`.

## Troubleshooting

Run `npm run preflight -- --android` first. It resolves Node, the JDK and the
Android SDK exactly as the config will, and prints a fix for each problem.
On success:

```
preflight ok (android): node 26.12.1, JAVA_HOME /opt/homebrew/opt/openjdk@17, DEVELOPER_DIR /Applications/Xcode.app/Contents/Developer, ANDROID_HOME /opt/homebrew/share/android-commandlinetools
```

The `JAVA_HOME`, `DEVELOPER_DIR` and `ANDROID_HOME` segments appear only when
those variables are set, so a shorter line is still a pass.

If that passes and a run still fails, work down this list.

### `Node version must be at least …` / Appium exits with code 1

Appium 4 needs Node `^22.22.2 || ^24.15.0 || >=26.0.0`. A Homebrew Node can
shadow nvm.

```bash
node -v            # want v26.x
nvm use 26         # if it prints v24.x
```

### `EADDRINUSE: address already in use 127.0.0.1:4723`

Two causes:

1. **Running both platforms at once with an older checkout.** Android and iOS now
   use different ports (4723 / 4724), so this shouldn't happen — see
   [Running Android and iOS at the same time](#running-android-and-ios-at-the-same-time).
2. **An interrupted run left Appium holding the port.** Find and stop it:

```bash
lsof -nP -iTCP:4723 -sTCP:LISTEN
lsof -nP -iTCP:4724 -sTCP:LISTEN
pkill -f "node_modules/appium/build/lib/main"
```

Avoid `pkill -f appium` — it also matches your own shell.

### `Cannot verify the signature of …apk` / `Unable to locate a Java Runtime`

Appium runs `apksigner` on Android, which needs a real JDK; `/usr/bin/java` is a
stub. The config finds a Homebrew JDK automatically. If preflight says
`No JDK found`:

```bash
brew install openjdk@17
export JAVA_HOME=$(brew --prefix openjdk@17)
```

If you set `JAVA_HOME` yourself and it's wrong, preflight names it instead of
silently substituting another JDK.

### `adb: device offline` / `Could not find a connected Android device in 20000ms`

The emulator booted but wasn't usable: usually a leftover emulator, or one still
shutting down (~15–20s).

```bash
adb devices
adb -s emulator-5554 emu kill     # then wait for it to disappear
```

You don't need to start an emulator first; the service does it, and reuses one
that's already up.

### `element ("id=…") still not displayed after 15000ms`

The run worked but the locator is wrong. Dump the real tree instead of guessing:

```bash
adb shell uiautomator dump /sdcard/window.xml
adb shell cat /sdcard/window.xml | tr '>' '>\n' \
  | grep -o 'content-desc="[^"]*"' | grep -v '=""' | sort -u
```

Also see the failure screenshot in `screenshots/android/` and the Appium command
log in `logs/android/wdio-appium.log`.

### Screenshots are blank white images

Emulator GPU mode. `swiftshader_indirect` gives empty captures through Appium;
the service uses `-gpu host`. If you start the emulator yourself, pass it too.

### `iOS needs Xcode: xcrun simctl failed`

Command Line Tools alone can't run a simulator. Install Xcode from the App Store,
then either `sudo xcode-select -s /Applications/Xcode.app` or export
`DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer`.

### iOS: `Request timed out! ... POST /session`

Usually the first run. XCUITest has to build and launch WebDriverAgent, which can
exceed `connectionRetryTimeout` (120s here) on a cold cache. Run `npm run
test:ios` again once the build is cached. If it persists, raise
`connectionRetryTimeout` in `config/wdio.shared.conf.ts` and `appium:wdaLaunchTimeout`
in `config/wdio.ios.conf.ts`.

### iOS: no device found / simulator name not found

`IOS_DEVICE` and `IOS_VERSION` must match an installed runtime. List them with
`xcrun simctl list devices available` and override the two variables.

```bash
IOS_DEVICE="iPhone 17" IOS_VERSION="27.3" npm run test:ios:smoke
```

### iOS: physical device or `.ipa` fails to launch

A physical iOS device needs a signed `.ipa`, a trusted device connection, a
matching provisioning profile, and WebDriverAgent signing settings. A simulator
uses an unsigned `.app` bundle. Confirm the app format matches the target before
changing locators or timeouts.

### Allure: `Unable to locate a Java Runtime`, or the report 404s

Use `./scripts/allure.sh` (what the npm scripts call) so it finds a JDK, and open
a *generated* report: `npm run report`. Pointing `allure open` at
`allure-results` gives 404 on every request.
