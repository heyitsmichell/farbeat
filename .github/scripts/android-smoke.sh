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

run_flow light no
run_flow dark yes

adb logcat -d -b crash > "$OUT/crash-log.txt" 2>&1 || true
kill "$LOGCAT_PID" 2>/dev/null || true

if [ "$status" -ne 0 ]; then echo "At least one check failed. See the saved files."; fi
exit "$status"
