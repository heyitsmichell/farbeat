#!/usr/bin/env bash
# Starts the accessories test on the Android emulator. Usage: wear-android.sh <apk> <output dir>
set -uo pipefail
APK="$(realpath "$1")"; OUT="$(realpath -m "$2")"; REPO="$(pwd)"; ACC="$REPO/.github/scripts/wear-accounts.sh"
mkdir -p "$OUT/shots"
adb wait-for-device
adb shell 'while [ "$(getprop sys.boot_completed)" != "1" ]; do sleep 1; done'
adb install -r "$APK" || exit 1
adb shell settings put global hide_error_dialogs 1 || true
sleep 15
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1 || true
adb shell input keyevent KEYCODE_HOME || true
adb shell pm grant app.farbeat android.permission.POST_NOTIFICATIONS || true
adb shell cmd uimode night no
adb logcat -c; adb logcat -v time > "$OUT/logcat.txt" 2>&1 & LOGCAT=$!
"$ACC" wait && "$ACC" pair || exit 1
. "$RUNNER_TEMP/wear-accounts.env"; echo "::add-mask::$PW_A"
for i in 1 2; do
  (cd "$OUT" && maestro test --test-output-dir "$OUT/maestro" -e EMAIL="farbeat.app+wear$PLATFORM-$TEST_TAG-a@gmail.com" -e PASSWORD="$PW_A" "$REPO/.maestro/wear-log-in.yaml") && break
  echo "CHECK|sign-in try $i failed"
done
unset PW_A PW_B
python3 .github/scripts/wear-test.py android "$OUT"; code=$?
adb logcat -d -b crash > "$OUT/crash.txt" 2>&1 || true; kill $LOGCAT 2>/dev/null || true
echo "::group::Crash log"; tail -60 "$OUT/crash.txt"; echo "::endgroup::"
echo "::group::App log"; grep -aE "ReactNativeJS|AndroidRuntime|FATAL" "$OUT/logcat.txt" | tail -120; echo "::endgroup::"
grep -qE "Process: app.farbeat|FATAL EXCEPTION" "$OUT/crash.txt" && { echo "CHECK|FAIL the app crashed"; code=1; }
exit $code
