#!/usr/bin/env bash
# Installs the APK on the running emulator, runs the Maestro flows in light and dark mode,
# and saves screenshots, a screen recording per run and the device logs.
# Usage: android-smoke.sh <apk> <output dir>
set -uo pipefail

APK="$(realpath "$1")"
OUT="$(realpath -m "$2")"
REPO="$(pwd)"
FLOW="$REPO/.maestro/signed-out.yaml"
mkdir -p "$OUT"

adb wait-for-device
adb shell getprop ro.build.version.release > "$OUT/android-version.txt"
adb install -r "$APK" || { echo "Install failed"; exit 1; }

# The emulator's own apps can stall right after boot and show an "isn't responding" pop-up over
# Farbeat (run 3). Hide those pop-ups, give the system time to settle, and close any that is open.
adb shell settings put global hide_error_dialogs 1 || true
adb shell 'while [ "$(getprop sys.boot_completed)" != "1" ]; do sleep 1; done'
sleep 20
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1 || true
adb shell input keyevent KEYCODE_HOME || true

adb logcat -c
adb logcat -v time > "$OUT/logcat.txt" 2>&1 &
LOGCAT_PID=$!

status=0
run_flow() {
  local name="$1" night="$2"
  local dir="$OUT/$name"
  mkdir -p "$dir"
  adb shell cmd uimode night "$night"
  adb shell screenrecord --time-limit 170 "/sdcard/$name.mp4" &
  local rec=$!
  sleep 1
  # Run from the output folder so screenshots land there in every Maestro version.
  (cd "$dir" && maestro test --test-output-dir "$dir" --format junit --output "$dir/report.xml" "$FLOW") || status=1
  adb exec-out screencap -p > "$dir/last-screen.png" || true
  adb shell pkill -INT screenrecord || true
  wait "$rec" 2>/dev/null || true
  sleep 2
  adb pull "/sdcard/$name.mp4" "$dir/$name.mp4" || echo "No recording for $name"
  adb shell rm -f "/sdcard/$name.mp4" || true
}

# Prints what is on screen and what the app logged, straight into the run's log, so it can be read
# without downloading the saved files.
print_screen() {
  local name="$1"
  echo "::group::What the screen shows after the $name run"
  echo "App in front:"
  adb shell dumpsys activity activities | grep -E "topResumedActivity|mResumedActivity" | head -3 || true
  echo "Is the app running: $(adb shell pidof app.farbeat || echo no)"
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 || true
  adb shell cat /sdcard/ui.xml > "$OUT/$name/ui.xml" 2>/dev/null || true
  echo "Text and labels on screen:"
  grep -oE '(text|content-desc)="[^"]+"' "$OUT/$name/ui.xml" | head -60 || echo "(none found)"
  echo "::endgroup::"
}

print_logs() {
  echo "::group::Crash log"
  adb logcat -d -b crash | tail -80 || true
  echo "::endgroup::"
  echo "::group::App errors and JavaScript log (ReactNativeJS, AndroidRuntime, Expo)"
  grep -aE "ReactNativeJS|AndroidRuntime|FATAL|ReactNative|expo|Expo|farbeat|SoLoader|Hermes" "$OUT/logcat.txt" | grep -avE "I/chatty" | tail -200 || true
  echo "::endgroup::"
}

run_flow light no
print_screen light
run_flow dark yes
print_screen dark

adb logcat -d -b crash > "$OUT/crash-log.txt" 2>&1 || true
kill "$LOGCAT_PID" 2>/dev/null || true
print_logs

if [ "$status" -ne 0 ]; then echo "At least one check failed. See the saved files."; fi
exit "$status"
