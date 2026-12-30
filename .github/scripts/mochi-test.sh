#!/usr/bin/env bash
# Mochi colours check (QA-P2-362, the parts an emulator can show), signed in as the test couple.
# Every screen is printed into the run's log twice: the text and labels on it, and a small JPEG
# as base64 lines "SHOT|<name>|<n>|<data>", so it can be read without downloading the artifact.
# Usage: mochi-test.sh <apk> <output dir>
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

shot() { # shot <name>: picture + text of the screen, into the log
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

echo "::group::Waiting for the test accounts"
"$ACC" wait || { echo "Accounts not ready"; exit 1; }
"$ACC" pair || { echo "Pairing failed"; exit 1; }
echo "::endgroup::"

# Sign in as Test Ada (A) with Maestro; the password is masked in the log.
. "${RUNNER_TEMP:-/tmp}/mochi-accounts.env"; echo "::add-mask::$PW_A"
(cd "$OUT" && maestro test --test-output-dir "$OUT/maestro" -e EMAIL="farbeat.app+mochitest-a@gmail.com" -e PASSWORD="$PW_A" "$REPO/.maestro/mochi-log-in.yaml") || { note "FAIL sign-in"; fail=1; }
unset PW_A PW_B
shot 01-after-sign-in 5
$UI has "Open Farbeat" && { tap "Open Farbeat"; sleep 4; }
for i in 1 2 3; do $UI has "Not now|Maybe later|Skip|Close" && tap "Not now|Maybe later|Skip|Close"; done
shot 02-today-default 4

# 1. Nobody has picked: Settings row and page.
open settings; adb shell input swipe 540 1800 540 900 600; shot 03-settings-row
open settings/mochi; shot 04-your-mochi-default
# 2. Ada picks Mint in the app.
tap "Mint, Mochi color"; shot 05-ada-picked-mint 4
note "server says Ada's colour: $(as a GET '/rest/v1/profiles?select=mochi_colour&display_name=eq.Test%20Ada')"
# 3. Bo picks Sky on their phone (API); Ada's open page should change by itself.
colour b '"sky"'; shot 06-bo-picked-sky-live 6
# 4. Both the same colour.
colour b '"mint"'; shot 07-both-mint 6
# 5. Bo clears their colour: Bo is pink again.
colour b null; shot 08-bo-cleared 6
# 6. Ada picks Blush while Bo has none: Bo should turn yellow (clash rule).
tap "Blush, Mochi color"; shot 09-ada-blush-bo-default 4
# 7. Ada Mint, Bo Peach for the main screens.
tap "Mint, Mochi color"; colour b '"peach"'; shot 10-ada-mint-bo-peach 6
open ""; shot 11-today-mint-peach 5
adb shell input swipe 540 1900 540 700 600; shot 11b-today-mint-peach-lower 3
open together; shot 12-together 5
open us; shot 13-us 5
open sleep-together; shot 14-sleep-together 5
open study-room; shot 15-study-room 5
open recap; shot 16-recap 5
# Home cities so the map shows both home pins (Singapore and Tokyo).
as a POST /rest/v1/rpc/set_home_city '{"p_city":{"id":1880252,"lat":1.28967,"lon":103.85007,"label":"Singapore","region":null}}'
as b POST /rest/v1/rpc/set_home_city '{"p_city":{"id":1850147,"lat":35.6895,"lon":139.69171,"label":"Tokyo","region":null}}'
open map; shot 17-map 6
$UI has "Not now" && { tap "Not now"; shot 17b-map 4; }
# 8. Bo is asleep (sleep window now, Tokyo time): their Mochi stays Peach.
now=$(TZ=Asia/Tokyo date +%H); s=$(printf '%02d:00' $(( (10#$now + 23) % 24 ))); e=$(printf '%02d:00' $(( (10#$now + 2) % 24 )))
as b PATCH "/rest/v1/profiles?display_name=eq.Test%20Bo" "{\"sleep_start\":\"$s\",\"sleep_end\":\"$e\"}" | jq -c '.[0]|{sleep_start,sleep_end}'
open ""; adb shell am force-stop app.farbeat; open ""; shot 18-today-bo-asleep 8
as b PATCH "/rest/v1/profiles?display_name=eq.Test%20Bo" '{"sleep_start":"02:00","sleep_end":"04:00"}' >/dev/null
# 9. Vibes win: Bo "A bit busy" (Sky), Ada "Need a hug" (lavender).
cid=$(as b GET '/rest/v1/couple_members?select=couple_id' | jq -r '.[0].couple_id')
bid=$(as b GET '/auth/v1/user' | jq -r .id); aid=$(as a GET '/auth/v1/user' | jq -r .id)
as b POST /rest/v1/vibe_checkins "{\"couple_id\":\"$cid\",\"user_id\":\"$bid\",\"vibe\":\"busy\"}" | jq -c '.[0]|{vibe}' ; note "Bo vibe busy"
adb shell am force-stop app.farbeat; open ""; shot 19-today-bo-vibe-busy 8
as a POST /rest/v1/vibe_checkins "{\"couple_id\":\"$cid\",\"user_id\":\"$aid\",\"vibe\":\"need_a_hug\"}" | jq -c '.[0]|{vibe}' ; note "Ada vibe need_a_hug"
adb shell am force-stop app.farbeat; open ""; shot 20-today-both-vibes 8
adb shell input swipe 540 1900 540 700 600; shot 20b-today-my-vibe 3
open vibe; shot 21-vibe-page 5
open settings/mochi; shot 22-your-mochi-with-vibes 4
# 10. Dusk and Midnight.
for look in Dusk Midnight; do
  open settings/appearance; sleep 3; tap "$look.*"; sleep 2
  open settings/mochi; shot "23-your-mochi-$look" 4
  open ""; shot "24-today-$look" 5
done
open settings/appearance; sleep 3; tap "Light.*"; sleep 2
# 11. Large text on the picker.
adb shell settings put system font_scale 1.5; adb shell am force-stop app.farbeat
open settings/mochi; shot 25-your-mochi-large-text 8
adb shell settings put system font_scale 1.0

adb logcat -d -b crash > "$OUT/crash.txt" 2>&1 || true
kill $LOGCAT 2>/dev/null || true
echo "::group::Crash log"; cat "$OUT/crash.txt" | tail -60; echo "::endgroup::"
echo "::group::App log"; grep -aE "ReactNativeJS|AndroidRuntime|FATAL" "$OUT/logcat.txt" | tail -150; echo "::endgroup::"
exit $fail
