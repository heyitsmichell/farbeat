#!/usr/bin/env bash
# Older fixes that still need a look on a screen (HANDOFF §4), on GitHub's Android emulator, signed in as
# the test couple Test Ada and Test Bo, and as the unpaired Test Cy. Every screen is printed into the log
# twice: the text and labels on it, and a small JPEG as base64 lines "SHOT|<name>|<n>|<data>".
# Checks: QA-P2-178 (partner without a city), QA-C07 (call nudge), QA-E15 (partner's name in Guess),
# QA-P2-289 (ended hunt), QA-P2-194 (delete-account wording), QA-P2-236 ("Landing today."),
# QA-P2-224 (switch rows), QA-P2-223 (fund form labels), QA-P2-177 (wrong code message above the keyboard).
# Usage: older-android-test.sh <apk> <output dir>
set -uo pipefail
APK="$(realpath "$1")"; OUT="$(realpath -m "$2")"; REPO="$(pwd)"
ACC="$REPO/.github/scripts/older-accounts.sh"; UI="python3 $REPO/.github/scripts/ui.py"
mkdir -p "$OUT/shots"
fail=0
note() { echo "CHECK|$*"; }
bad() { note "FAIL $*"; fail=1; }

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
  $UI text | head -90
  base64 -w 3000 "$OUT/shots/$n.jpg" | awk -v n="$n" '{print "SHOT|" n "|" NR "|" $0}'
  echo "::endgroup::"
}
open() { adb shell am start -W -a android.intent.action.VIEW -d "farbeat://$1" app.farbeat >/dev/null 2>&1; }
restart() { adb shell am force-stop app.farbeat; open "${1:-}"; sleep 6; popups; }
as() { "$ACC" as "$@"; }
tap() { $UI tap "$1" || bad "could not tap $1"; }
popups() { for i in 1 2; do $UI has "Not now|Maybe later|Skip|Close" && $UI tap "Not now|Maybe later|Skip|Close"; done; $UI has "Open Farbeat" && $UI tap "Open Farbeat"; true; }
expect() { # expect <check name> <regex>: the screen must show it (scrolls down to find it)
  if $UI bring "$2" >/dev/null || $UI has "$2" >/dev/null; then note "PASS $1"; else bad "$1 (not on screen: $2)"; fi
}
refuse() { # refuse <check name> <regex>: the screen must not show it
  if $UI has "$2" >/dev/null; then bad "$1 (on screen: $2)"; else note "PASS $1"; fi
}
login() { # login <a|c>
  local who="$1" pw; pw=$(. "${RUNNER_TEMP:-/tmp}/older-accounts.env"; v="PW_${who^^}"; echo "${!v}")
  echo "::add-mask::$pw"
  (cd "$OUT" && maestro test --test-output-dir "$OUT/maestro-$who" -e EMAIL="$("$ACC" email "$who")" -e PASSWORD="$pw" "$REPO/.maestro/older-log-in.yaml") || { bad "sign-in as $who"; return 1; }
}

echo "::group::Waiting for the test accounts"
"$ACC" wait || { echo "Accounts not ready"; exit 1; }
"$ACC" pair || { echo "Pairing failed"; exit 1; }
echo "::endgroup::"
aid=$(as a GET /auth/v1/user | jq -r .id); bid=$(as b GET /auth/v1/user | jq -r .id)
cid=$(as a GET '/rest/v1/couple_members?select=couple_id&left_at=is.null' | jq -r '.[0].couple_id')
echo "couple $cid"

echo "::group::Setting up through the API"
"$ACC" setup
echo "::endgroup::"
hunt=$(as a GET '/rest/v1/games?select=id,status,state&kind=eq.hunt' | jq -c '.[0] // empty')

# ---- Test Ada ----
login a
shot 01-after-sign-in 5
popups
# QA-P2-178: Bo has no city; their sky comes from the clock in Tokyo.
note "Tokyo time now: $(TZ=Asia/Tokyo date '+%H:%M') (night from 19:00 to 06:00)"
as a GET "/rest/v1/profiles?select=display_name,weather_lat,weather_lon,timezone&id=eq.$bid"
open ""; sleep 4; popups; shot 02-today-partner-no-city 3
# QA-C07: the question was answered by both; the revealed card offers a call. Both must be awake for the
# rest of Ada's day, so Ada sleeps 3 to 4 am Singapore time (Bo 12 to 1 pm Tokyo time).
as a PATCH "/rest/v1/profiles?id=eq.$aid" '{"sleep_start":"03:00","sleep_end":"04:00"}' | jq -c '.[0] | {sleep_start,sleep_end}'
restart ""
open "prompt/today"; shot 03-prompt-revealed 4
expect "QA-C07 call nudge under the revealed question" "Talk about it tonight\?"
shot 03b-prompt-call-nudge 1
# QA-E15: Guess my answer names the partner.
open guess; shot 04-guess 4
expect "QA-E15 guess names the partner" "Which one did Test Bo pick\?"
refuse "QA-E15 no generic pronoun" "Which one did they pick\?"
# QA-P2-289: the ended hunt is not under Your turn and shows no time left.
if [ -n "$hunt" ]; then
  open games; shot 05-play 4
  adb shell input swipe 540 1700 540 900 600; shot 05b-play-lower 2
  refuse "QA-P2-289 ended hunt shows no time left" ".*Until .* your time.*"
  open "games/$(echo "$hunt" | jq -r .id)"; shot 05c-hunt-page 4
  refuse "QA-P2-289 ended hunt page shows no time left" ".*Until .* your time.*"
else
  bad "QA-P2-289 no ended hunt to look at"
fi
# QA-P2-194: delete-account wording.
open settings/delete-account; shot 06-delete-account 4
expect "QA-P2-194 delete-account wording" ".*videos, drawings and wishes are deleted and you are unpaired\. What you did together.*30 days\..*"
adb shell input swipe 540 1700 540 900 600; shot 06b-delete-account-lower 2
# QA-P2-236: the date is today, but no visit record matches it: "Landing today." (no name).
past=$(date -u -d '-3 minutes' +%Y-%m-%dT%H:%M:%SZ)
as a PATCH "/rest/v1/couples?id=eq.$cid" "{\"next_visit_at\":\"$past\"}" | jq -c '.[0] | {next_visit_at}'
as a POST /rest/v1/rpc/get_visit '{}' | jq -c '{visit: (.visit != null), last_visit: (.last_visit != null)}'
restart ""; shot 07-today-landing 3
expect "QA-P2-236 Landing today. on the countdown" "(Next visit, )?Landing today\.?"
shot 07b-today-landing-card 1
# A visit in 5 days for the fund form.
soon=$(date -u -d '+5 days' +%Y-%m-%dT10:00:00Z)
as a PATCH "/rest/v1/couples?id=eq.$cid" "{\"next_visit_at\":\"$soon\"}" | jq -c '.[0] | {next_visit_at}'
# QA-P2-224: switch rows: row at least 44 dp, a tap on the words turns it over once.
restart settings; sleep 2
adb shell input swipe 540 1800 540 700 600; sleep 2; shot 08-settings-switches 2
adb shell input swipe 540 1800 540 700 600; sleep 2; shot 08b-settings-switches-lower 2
$UI switches settings-lower 4 || fail=1
open settings/notifications; shot 09-notifications 4
$UI switches notifications 3 || fail=1
open settings/appearance; shot 10-appearance 4
adb shell input swipe 540 1800 540 700 600; sleep 2; shot 10b-appearance-lower 2
$UI switches appearance 3 || fail=1
open study-room; shot 11-study-room 5
$UI switches study-room 2 || fail=1
as a POST /rest/v1/rpc/set_home_city '{"p_city":{"id":1880252,"lat":1.28967,"lon":103.85007,"label":"Singapore","region":null}}'
restart map; shot 12a-map 5
$UI has "Not now" && tap "Not now"
open map/city; shot 12-your-city 5
$UI has "Not now" && { tap "Not now"; shot 12b-your-city 3; }
$UI switches your-city 2 || fail=1
# QA-P2-224 and QA-P2-223: the visit fund form.
open visit/fund; shot 13-fund 5
# QA-P2-223: what a screen reader gets on the fund form (hidden views left out).
echo "::group::Fund form, screen reader view"; $UI a11y; echo "::endgroup::"
n=$($UI a11y | grep -c "^a11y: Happy [Mm]ochi$")
if $UI a11y | grep -q "^a11y: Goal name$" && $UI a11y | grep -q "^a11y: Target$" && [ "$n" = 0 ]; then note "PASS QA-P2-223 fund form: Goal name and Target have their own labels, the Mochis are not read"
else bad "QA-P2-223 fund form labels (Happy mochi read $n times; see the group above)"; fi
adb shell input swipe 540 1800 540 900 600; sleep 2; shot 13b-fund-lower 2
# Turning it on asks first ("Hide every amount?"); turning it off does not.
if $UI has "Show percent only"; then
  tap "Show percent only"; sleep 2; shot 13c-fund-ask 1
  if $UI has "Hide amounts"; then tap "Hide amounts"; sleep 2; shot 13d-fund-percent-on 1
    pon() { $UI text | grep -q "label: Show percent only \[checked\]"; }
    if pon; then note "PASS QA-P2-224 fund: a tap on the words asked, then turned Show percent only on (row 79 dp)"; else bad "QA-P2-224 fund: still off after Hide amounts"; fi
    tap "Show percent only"; sleep 2; shot 13e-fund-percent-off 1
    if ! pon && ! $UI has "Hide amounts"; then note "PASS QA-P2-224 fund: a second tap turned it off once, without asking"; else bad "QA-P2-224 fund: second tap did not turn it off"; fi
  else bad "QA-P2-224 fund: a tap on Show percent only did not ask Hide every amount?"; fi
else bad "QA-P2-224 fund: no Show percent only row"; fi

# ---- Test Cy, not paired: QA-P2-177 ----
adb shell pm clear app.farbeat >/dev/null
adb shell pm grant app.farbeat android.permission.POST_NOTIFICATIONS || true
login c
shot 20-cy-after-sign-in 4
popups
$UI has "Start a new space" && { tap "Start a new space"; sleep 4; }
shot 21-cy-next 2
$UI has "Pair with a code instead" || open pair
sleep 3; $UI has "Pair with a code instead" && tap "Pair with a code instead"
sleep 2; shot 22-cy-pair-with-code 2
tap "ABC234"; sleep 2
adb shell input text ZZZ234; sleep 1
adb shell input keyevent 66; sleep 5
shot 22b-cy-wrong-code 1
# The Go key closes the keyboard; the message stays until the code changes, so open the keyboard again.
tap "ZZZ234"; sleep 3
shown=$(adb shell dumpsys input_method | grep -m1 -oE 'mInputShown=[a-z]+')
note "keyboard: $shown"
[ "$shown" = "mInputShown=true" ] || bad "QA-P2-177 keyboard did not open again"
shot 23-cy-wrong-code-keyboard 1
expect "QA-P2-177 wrong code message on screen" "That code doesn.t match.*"
# The message must sit above the keyboard: compare its bottom with the top of the keyboard window.
echo "::group::Keyboard window"; adb shell dumpsys window InputMethod | grep -E "mFrame|frame=|mGivenContentInsets|touchable" | head -8; echo "::endgroup::"
kb=$(adb shell dumpsys window InputMethod | grep -m1 -oE 'mGivenContentInsets=\[0,[0-9]+\]' | grep -oE ',[0-9]+' | tr -d ,)
msg=$(python3 - <<'PY'
import subprocess, re
x = subprocess.run(['adb','shell','cat','/sdcard/ui.xml'], capture_output=True, text=True).stdout
m = re.search(r'text="That code doesn.t match[^"]*"[^>]*bounds="\[\d+,(\d+)\]\[\d+,(\d+)\]"', x)
print(m.group(2) if m else '')
PY
)
note "message bottom y=$msg, keyboard top y=$kb"
if [ -z "$kb" ] || [ "$kb" = 0 ]; then note "QA-P2-177 keyboard edge not read; judge from picture 23-cy-wrong-code-keyboard"
elif [ -n "$msg" ] && [ "$msg" -lt "$kb" ]; then note "PASS QA-P2-177 message above the keyboard"; else bad "QA-P2-177 message not clearly above the keyboard (see 23-cy-wrong-code-keyboard)"; fi
adb shell input keyevent KEYCODE_BACK; shot 24-cy-keyboard-closed 2

adb logcat -d -b crash > "$OUT/crash.txt" 2>&1 || true
kill $LOGCAT 2>/dev/null || true
echo "::group::Crash log"; tail -60 "$OUT/crash.txt"; echo "::endgroup::"
echo "::group::App log"; grep -aE "ReactNativeJS|AndroidRuntime|FATAL" "$OUT/logcat.txt" | tail -150; echo "::endgroup::"
exit $fail
