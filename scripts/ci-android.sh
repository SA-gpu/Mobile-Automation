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

# Start from an empty log so the capture covers the whole run: the app launch,
# the ANR, and everything before them. The old capture read only the last 800
# lines, so the trigger was already gone by the time it was saved.
adb logcat -c

# Record the full log while the tests run, so nothing is lost to a rolling
# buffer. Stopped in the failure path below and at exit.
adb logcat -v threadtime > ci-artifacts/logcat-full.txt &
LOGCAT_PID=$!

npm run test:android
rc=$?

kill "$LOGCAT_PID" 2>/dev/null
wait "$LOGCAT_PID" 2>/dev/null

if [ "$rc" -ne 0 ]; then
  echo "Tests failed ($rc); capturing device state into ci-artifacts/"
  adb exec-out screencap -p > ci-artifacts/android-failure.png
  adb shell uiautomator dump /sdcard/window.xml >/dev/null 2>&1 \
    && adb pull /sdcard/window.xml ci-artifacts/window.xml
  adb shell dumpsys activity activities 2>/dev/null \
    | grep -E "mResumedActivity|topResumedActivity|mFocusedApp" > ci-artifacts/foreground.txt
  # Anything the device still holds: ANR traces and crash buffers, if present.
  adb shell ls /data/anr/ > ci-artifacts/anr-list.txt 2>/dev/null
  adb pull /data/anr/ ci-artifacts/anr/ >/dev/null 2>&1 || true
  adb logcat -b crash -d > ci-artifacts/logcat-crash.txt 2>/dev/null
  adb shell dumpsys window windows 2>/dev/null | grep -E "mCurrentFocus|mFocusedApp" > ci-artifacts/focus.txt
fi

exit "$rc"
