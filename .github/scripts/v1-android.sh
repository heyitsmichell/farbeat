#!/usr/bin/env bash
# Runs one group of the version 1.0.0 test on the Android emulator. Usage: v1-android.sh <group> <output dir>
set -uo pipefail
G="$1"; OUT="$(realpath -m "$2")"; S=.github/scripts; mkdir -p "$OUT/shots"
[ "$G" = older ] && exec bash $S/older-android-test.sh "$APP_FILE" "$OUT"
adb wait-for-device
adb shell 'while [ "$(getprop sys.boot_completed)" != "1" ]; do sleep 1; done'
adb install -r "$APP_FILE" || exit 1
adb shell settings put global hide_error_dialogs 1 || true
sleep 10
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1 || true
adb shell input keyevent KEYCODE_HOME || true
adb shell pm grant app.farbeat android.permission.POST_NOTIFICATIONS || true
adb logcat -c; adb logcat -v time > "$OUT/logcat.txt" 2>&1 & LOGCAT=$!
bash $S/v1-accounts.sh wait a b && bash $S/v1-accounts.sh pair || exit 1
python3 $S/v1_$G.py android "$OUT"; code=$?
adb logcat -d -b crash > "$OUT/crash.txt" 2>&1 || true; kill $LOGCAT 2>/dev/null || true
echo "::group::Crash log"; tail -60 "$OUT/crash.txt"; echo "::endgroup::"
echo "::group::App log"; grep -aE "ReactNativeJS|AndroidRuntime|FATAL" "$OUT/logcat.txt" | grep -v RevenueCat | tail -120; echo "::endgroup::"
grep -qE "Process: app.farbeat|FATAL EXCEPTION" "$OUT/crash.txt" && { echo "CHECK|FAIL the app crashed"; code=1; }
exit $code
