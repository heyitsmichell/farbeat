#!/usr/bin/env bash
# "Your Mochi" row in Settings (QA-P2-362, the row earlier runs never scrolled to), signed in as the test couple.
# Scrolls Settings to the LOOK section, checks the row name and colour, opens it, and repeats in Dusk, Midnight and large text.
# Usage: mochi-settings-test.sh <apk> <output dir>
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
row() { # row <colour name> <shot name>: Settings scrolled to the row, the row's label checked
  open settings; sleep 4
  if $UI bring "Your Mochi\. .*"; then
    $UI has "Your Mochi\. $1" && note "PASS row says Your Mochi · $1" || { note "FAIL row does not say $1"; fail=1; }
  else note "FAIL row not found"; fail=1; fi
  shot "$2" 2
}
opens() { # opens <shot name>: tap the row, the colour page shows
  tap "Your Mochi\. .*"; sleep 3
  $UI has "Mint, Mochi color" && note "PASS row opens the colour page" || { note "FAIL row did not open the colour page"; fail=1; }
  shot "$1" 2
}

echo "::group::Waiting for the test accounts"
"$ACC" wait || { echo "Accounts not ready"; exit 1; }
"$ACC" pair || { echo "Pairing failed"; exit 1; }
echo "::endgroup::"

. "${RUNNER_TEMP:-/tmp}/mochi-accounts.env"; echo "::add-mask::$PW_A"
(cd "$OUT" && maestro test --test-output-dir "$OUT/maestro" -e EMAIL="farbeat.app+mochitest-a@gmail.com" -e PASSWORD="$PW_A" "$REPO/.maestro/mochi-log-in.yaml") || { note "FAIL sign-in"; fail=1; }
unset PW_A PW_B
shot 01-after-sign-in 5
$UI has "Open Farbeat" && { tap "Open Farbeat"; sleep 4; }
for i in 1 2 3; do $UI has "Not now|Maybe later|Skip|Close" && tap "Not now|Maybe later|Skip|Close"; done

# 1. Nobody has picked: row shows Butter (the default).
row Butter 02-row-default-light
opens 03-row-opens-page
# 2. Ada picks Mint on the page; back in Settings the row says Mint.
tap "Mint, Mochi color"; sleep 3
row Mint 04-row-mint-light
# 3. Dusk and Midnight.
for look in Dusk Midnight; do
  open settings/appearance; sleep 3; tap "$look.*"; sleep 2
  row Mint "05-row-mint-$look"
  opens "06-page-$look"
done
open settings/appearance; sleep 3; tap "Light.*"; sleep 2
# 4. Large text.
adb shell settings put system font_scale 1.5; adb shell am force-stop app.farbeat
row Mint 07-row-mint-large-text
opens 08-page-large-text
adb shell settings put system font_scale 1.0

adb logcat -d -b crash > "$OUT/crash.txt" 2>&1 || true
kill $LOGCAT 2>/dev/null || true
echo "::group::Crash log"; cat "$OUT/crash.txt" | tail -60; echo "::endgroup::"
echo "::group::App log"; grep -aE "ReactNativeJS|AndroidRuntime|FATAL" "$OUT/logcat.txt" | tail -80; echo "::endgroup::"
exit $fail
