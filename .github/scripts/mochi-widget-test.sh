#!/usr/bin/env bash
# Distance widget in the Mochi colours (QA-P2-360, Android part), signed in as the test couple.
# Puts the widget on the emulator's home screen through the app's own "Add the distance widget" row,
# then changes colours and prints the home screen into the log (text and a small JPEG, as mochi-test.sh).
# Usage: mochi-widget-test.sh <apk> <output dir>
set -uo pipefail
APK="$(realpath "$1")"; OUT="$(realpath -m "$2")"; REPO="$(pwd)"
ACC="$REPO/.github/scripts/mochi-accounts.sh"; UI="python3 $REPO/.github/scripts/ui.py"
mkdir -p "$OUT/shots"
fail=0
note() { echo "CHECK|$*"; }

adb wait-for-device
adb install -r "$APK" || { echo "Install failed"; exit 1; }
adb shell settings put global hide_error_dialogs 1 || true
adb shell 'while [ "$(getprop sys.boot_completed)" != "1" ]; do sleep 1; done'
sleep 15
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1 || true
adb shell input keyevent KEYCODE_HOME || true
adb shell pm grant app.farbeat android.permission.POST_NOTIFICATIONS || true
adb shell cmd uimode night no
adb logcat -c; adb logcat -v time > "$OUT/logcat.txt" 2>&1 & LOGCAT=$!

shot() {
  local n="$1"; sleep "${2:-3}"
  adb exec-out screencap -p > "$OUT/shots/$n.png" 2>/dev/null
  convert "$OUT/shots/$n.png" -resize 540x -quality 90 "$OUT/shots/$n.jpg" 2>/dev/null
  echo "::group::Screen $n"
  $UI text | head -80
  base64 -w 3000 "$OUT/shots/$n.jpg" | awk -v n="$n" '{print "SHOT|" n "|" NR "|" $0}'
  echo "::endgroup::"
}
open() { adb shell am start -W -a android.intent.action.VIEW -d "farbeat://$1" app.farbeat >/dev/null 2>&1; }
as() { "$ACC" as "$@"; }
colour() { as "$1" POST /rest/v1/rpc/set_mochi_colour "{\"p_colour\":$2}" >/dev/null; note "$1 set colour $2 via the API"; }
tap() { $UI tap "$1" || { note "FAIL could not tap $1"; fail=1; }; }
# The app writes the widget's text when it is open; then the home screen shows it.
refresh() { open ""; sleep 8; adb shell input keyevent KEYCODE_HOME; }

echo "::group::Waiting for the test accounts"
"$ACC" wait || { echo "Accounts not ready"; exit 1; }
"$ACC" pair || { echo "Pairing failed"; exit 1; }
as a POST /rest/v1/rpc/set_home_city '{"p_city":{"id":1880252,"lat":1.28967,"lon":103.85007,"label":"Singapore","region":null}}'
as b POST /rest/v1/rpc/set_home_city '{"p_city":{"id":1850147,"lat":35.6895,"lon":139.69171,"label":"Tokyo","region":null}}'
colour a '"mint"'; colour b '"peach"'
echo "::endgroup::"

. "${RUNNER_TEMP:-/tmp}/mochi-accounts.env"; echo "::add-mask::$PW_A"
(cd "$OUT" && maestro test --test-output-dir "$OUT/maestro" -e EMAIL="farbeat.app+mochitest-a@gmail.com" -e PASSWORD="$PW_A" "$REPO/.maestro/mochi-log-in.yaml") || { note "FAIL sign-in"; fail=1; }
unset PW_A PW_B
$UI has "Open Farbeat" && { tap "Open Farbeat"; sleep 4; }

# 1. Add the widget from the map's own row, then the system's question.
open map; sleep 6
$UI has "Not now" && tap "Not now"
shot 01-map-before-adding 2
tap "Keep this line close.*|.*Add the distance widget.*"
shot 02-farbeat-add-sheet 4
# Farbeat's own sheet first ("Add to Home Screen"), then the launcher's question with its own Add button.
tap "Add to Home Screen"
shot 02b-system-add-question 5
$UI tap "Add to home screen" || $UI tap "Add automatically" || $UI tap "Add" || { note "FAIL no Add button from the launcher"; fail=1; }
sleep 5
shot 02c-after-add 2
adb shell input keyevent KEYCODE_HOME
shot 03-home-ada-mint-bo-peach 8
note "Farbeat widgets bound: $(adb shell dumpsys appwidget | grep -cE 'provider=.*app.farbeat.*Distance' )"

# 2. Colours change: Bo Sky, then both Mint, then Bo clears (pink), then Ada Butter by default? (Ada keeps Mint)
colour b '"sky"'; refresh; shot 04-home-bo-sky 8
colour b '"mint"'; refresh; shot 05-home-both-mint 8
colour b null; refresh; shot 06-home-bo-cleared 8
colour a null; refresh; shot 07-home-both-default 8
# 3. Dark look on the phone (the widget follows the phone unless a look was picked).
colour a '"mint"'; colour b '"peach"'; adb shell cmd uimode night yes; refresh; shot 08-home-dark-mint-peach 8
adb shell cmd uimode night no

adb logcat -d -b crash > "$OUT/crash.txt" 2>&1 || true
kill $LOGCAT 2>/dev/null || true
echo "::group::Crash log"; tail -60 "$OUT/crash.txt"; echo "::endgroup::"
echo "::group::Widget log"; grep -aE "Glance|AppWidget|DistanceWidget|couplewidget|FATAL|AndroidRuntime" "$OUT/logcat.txt" | tail -120; echo "::endgroup::"
exit $fail
