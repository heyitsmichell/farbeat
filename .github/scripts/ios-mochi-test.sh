#!/usr/bin/env bash
# Mochi colours check on the iPhone simulator (QA-P2-362, the parts a simulator can show), signed in as
# the iPhone test couple, then a try at putting the Distance widget on the Home Screen (QA-P2-360).
# Every screen is printed into the run's log twice: the text and labels on it, and a small JPEG as
# base64 lines "SHOT|<name>|<n>|<data>", so it can be read without downloading the artifact.
# Usage: ios-mochi-test.sh <Farbeat.app> <simulator udid> <output dir>
set -uo pipefail
APP="$1"; UDID="$2"; OUT="$3"; REPO="$(pwd)"
mkdir -p "$OUT/shots" "$OUT/flows"; OUT="$(cd "$OUT" && pwd)"
ACC="$REPO/.github/scripts/ios-accounts.sh"; UIPY="$REPO/.github/scripts/ios-ui.py"
BID=app.farbeat
fail=0; k=0
note() { echo "CHECK|$*"; }
mflow() { # mflow <appId> <yaml commands...>: runs a small Maestro flow
  local id="$1"; shift; k=$((k+1)); local f="$OUT/flows/step$k.yaml"
  printf 'appId: %s\n---\n%s\n' "$id" "$*" > "$f"
  maestro --device "$UDID" test "$f" > "$OUT/flows/step$k.log" 2>&1
}
tap() { mflow "$BID" "- tapOn: \"$1\"" || { note "FAIL could not tap $1"; fail=1; }; }
tapif() { mflow "$BID" "- runFlow:
    when:
      visible: \"$1\"
    commands:
      - tapOn: \"$1\"" || true; }
scroll() { mflow "$BID" '- swipe:
    start: "50%,80%"
    end: "50%,30%"' || true; }
go() { xcrun simctl openurl "$UDID" "farbeat://$1" || note "FAIL open farbeat://$1"; }
stop() { xcrun simctl terminate "$UDID" "$BID" >/dev/null 2>&1 || true; }
printshot() { # printshot <name> <png>
  local n="$1" png="$2"
  sips -Z 540 -s format jpeg -s formatOptions 70 "$png" --out "$OUT/shots/$n.jpg" >/dev/null 2>&1
  base64 -b 3000 -i "$OUT/shots/$n.jpg" | awk -v n="$n" '{print "SHOT|" n "|" NR "|" $0}'
}
shot() { # shot <name> [seconds]: picture + text of the screen, into the log
  local n="$1"; sleep "${2:-3}"
  xcrun simctl io "$UDID" screenshot "$OUT/shots/$n.png" >/dev/null 2>&1
  echo "::group::Screen $n"
  maestro --device "$UDID" hierarchy 2>/dev/null | python3 "$UIPY" | head -80
  printshot "$n" "$OUT/shots/$n.png"
  echo "::endgroup::"
}
as() { "$ACC" as "$@"; }
colour() { as "$1" POST /rest/v1/rpc/set_mochi_colour "{\"p_colour\":$2}" >/dev/null; note "$1 set colour $2 via the API"; }

xcrun simctl ui "$UDID" appearance light || true
xcrun simctl install "$UDID" "$APP" || { echo "Install failed"; exit 1; }
xcrun simctl spawn "$UDID" log stream --level error --predicate 'process == "Farbeat" OR process CONTAINS "QuickHeart" OR process CONTAINS "ExpoWidgets"' > "$OUT/app-log.txt" 2>&1 & LOGP=$!

echo "::group::Waiting for the test accounts"
"$ACC" wait || { echo "Accounts not ready"; exit 1; }
"$ACC" pair || { echo "Pairing failed"; exit 1; }
echo "::endgroup::"

# Sign in as Test Ada (A) with Maestro; the password is masked in the log.
. "${RUNNER_TEMP:-/tmp}/ios-accounts.env"
(cd "$REPO/.maestro/ios" && maestro --device "$UDID" test --test-output-dir "$OUT/maestro" -e EMAIL="farbeat.app+iostest-a@gmail.com" -e PASSWORD="$PW_A" log-in.yaml) || { note "FAIL sign-in"; fail=1; }
unset PW_A PW_B
shot 01-after-sign-in 5
tapif "Open Farbeat"; sleep 3
for i in 1 2 3; do tapif "Not now|Maybe later|Skip|Close|Allow"; done
shot 02-today-default 4

# 1. Nobody has picked: Settings row and page.
go settings; sleep 3; scroll; shot 03-settings-row
go settings/mochi; shot 04-your-mochi-default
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
go ""; shot 11-today-mint-peach 5
scroll; shot 11b-today-mint-peach-lower 3
go together; shot 12-together 5
go us; shot 13-us 5
go sleep-together; shot 14-sleep-together 5
go study-room; shot 15-study-room 5
go recap; shot 16-recap 5
# Home cities so the map and the Distance widget have both homes (Singapore and Tokyo).
as a POST /rest/v1/rpc/set_home_city '{"p_city":{"id":1880252,"lat":1.28967,"lon":103.85007,"label":"Singapore","region":null}}'
as b POST /rest/v1/rpc/set_home_city '{"p_city":{"id":1850147,"lat":35.6895,"lon":139.69171,"label":"Tokyo","region":null}}'
go map; shot 17-map 6
tapif "Not now"; shot 17b-map 4
# 8. Bo is asleep (sleep window now, Tokyo time): their Mochi stays Peach.
now=$(TZ=Asia/Tokyo date +%H); s=$(printf '%02d:00' $(( (10#$now + 23) % 24 ))); e=$(printf '%02d:00' $(( (10#$now + 2) % 24 )))
as b PATCH "/rest/v1/profiles?display_name=eq.Test%20Bo" "{\"sleep_start\":\"$s\",\"sleep_end\":\"$e\"}" | jq -c '.[0]|{sleep_start,sleep_end}'
stop; go ""; shot 18-today-bo-asleep 8
as b PATCH "/rest/v1/profiles?display_name=eq.Test%20Bo" '{"sleep_start":"02:00","sleep_end":"04:00"}' >/dev/null
# 9. Vibes win: Bo "A bit busy" (Sky), Ada "Need a hug" (lavender).
cid=$(as b GET '/rest/v1/couple_members?select=couple_id' | jq -r '.[0].couple_id')
bid=$(as b GET '/auth/v1/user' | jq -r .id); aid=$(as a GET '/auth/v1/user' | jq -r .id)
as b POST /rest/v1/vibe_checkins "{\"couple_id\":\"$cid\",\"user_id\":\"$bid\",\"vibe\":\"busy\"}" | jq -c '.[0]|{vibe}' ; note "Bo vibe busy"
stop; go ""; shot 19-today-bo-vibe-busy 8
as a POST /rest/v1/vibe_checkins "{\"couple_id\":\"$cid\",\"user_id\":\"$aid\",\"vibe\":\"need_a_hug\"}" | jq -c '.[0]|{vibe}' ; note "Ada vibe need_a_hug"
stop; go ""; shot 20-today-both-vibes 8
scroll; shot 20b-today-my-vibe 3
go vibe; shot 21-vibe-page 5
go settings/mochi; shot 22-your-mochi-with-vibes 4
# 10. Dusk and Midnight.
for look in Dusk Midnight; do
  go settings/appearance; sleep 3; tap "$look.*"; sleep 2
  go settings/mochi; shot "23-your-mochi-$look" 4
  go ""; shot "24-today-$look" 5
done
go settings/appearance; sleep 3; tap "Light.*"; sleep 2
# 11. Large text on the picker.
xcrun simctl ui "$UDID" content_size accessibility-medium || true; stop
go settings/mochi; shot 25-your-mochi-large-text 8
xcrun simctl ui "$UDID" content_size large || true
# 12. Distance widget on the Home Screen (best effort: the Home Screen editor needs long presses).
stop; go ""; sleep 8
echo "::group::Distance widget on the Home Screen"
mkdir -p "$OUT/widget"
(cd "$OUT/widget" && maestro --device "$UDID" test "$REPO/.maestro/ios/add-distance-widget.yaml") && note "widget flow finished" || note "widget flow stopped early"
for f in "$OUT"/widget/*.png; do [ -e "$f" ] && printshot "$(basename "$f" .png)" "$f"; done
echo "::endgroup::"
xcrun simctl io "$UDID" screenshot "$OUT/shots/26-home-screen.png" >/dev/null 2>&1; shot 26-home-screen 2

kill $LOGP 2>/dev/null || true
echo "::group::App errors"; tail -150 "$OUT/app-log.txt"; echo "::endgroup::"
echo "::group::Crash reports"; ls ~/Library/Logs/DiagnosticReports 2>/dev/null | grep -i -E "farbeat|quickheart|expowidget" || echo "(none)"; echo "::endgroup::"
exit $fail
