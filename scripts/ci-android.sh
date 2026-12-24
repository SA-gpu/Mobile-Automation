#!/bin/sh
# Runs inside reactivecircus/android-emulator-runner's `script:`, which executes
# each line of its input as a separate command and cannot express a
# "run, and on failure capture the screen" sequence. A script file can.
#
# On failure, grab what the device was showing, so a "~Login still not
# displayed" is diagnosable from the artifact instead of guesswork.
set +e

adb devices
echo "Emulator ready: $(adb -s emulator-5554 emu avd name | head -1)"

mkdir -p ci-artifacts

npm run test:android
rc=$?

if [ "$rc" -ne 0 ]; then
  echo "Tests failed ($rc); capturing device state into ci-artifacts/"
  adb exec-out screencap -p > ci-artifacts/android-failure.png
  adb shell uiautomator dump /sdcard/window.xml >/dev/null 2>&1 \
    && adb pull /sdcard/window.xml ci-artifacts/window.xml
  adb shell dumpsys activity activities 2>/dev/null \
    | grep -E "mResumedActivity|topResumedActivity|mFocusedApp" > ci-artifacts/foreground.txt
  adb logcat -d -t 800 > ci-artifacts/logcat.txt
fi

exit "$rc"
