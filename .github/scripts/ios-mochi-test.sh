#!/usr/bin/env bash
# Mochi colours check on the iPhone simulator (QA-P2-362, the parts a simulator can show), signed in as
# the iPhone test couple, then a try at putting the Distance widget on the Home Screen (QA-P2-360).
# Maestro takes about a minute to start on iOS, so the checks run as a few long flows (.maestro/ios),
# which call the API as the couple themselves (api.js). Every picture is printed into the run's log as
# base64 lines "SHOT|<name>|<n>|<data>" (small JPEG), so it can be read without downloading the artifact.
# Usage: ios-mochi-test.sh <Farbeat.app> <simulator udid> <output dir>
set -uo pipefail
APP="$1"; UDID="$2"; OUT="$3"; REPO="$(pwd)"; FLOWS="$REPO/.maestro/ios"
mkdir -p "$OUT/shots"; OUT="$(cd "$OUT" && pwd)"
ACC="$REPO/.github/scripts/ios-accounts.sh"
export MAESTRO_CLI_NO_ANALYTICS=1
fail=0
note() { echo "CHECK|$*"; }
as() { "$ACC" as "$@"; }
flow() { # flow <name> <file> [more maestro args]: one Maestro run, pictures land in $OUT/shots
  local n="$1" f="$2"; shift 2
  echo "::group::Flow $n"
  (cd "$OUT/shots" && maestro --device "$UDID" test --test-output-dir "$OUT/maestro-$n" "$@" "$FLOWS/$f") && note "flow $n finished" || { note "FAIL flow $n stopped early"; fail=1; find "$OUT/maestro-$n" -name 'maestro.log' -exec grep -iE -m 30 'exception|error|failed' {} \; ; }
  echo "::endgroup::"
}

xcrun simctl ui "$UDID" appearance light || true
xcrun simctl install "$UDID" "$APP" || { echo "Install failed"; exit 1; }
xcrun simctl spawn "$UDID" log stream --level error --predicate 'process == "Farbeat" OR process CONTAINS "QuickHeart" OR process CONTAINS "ExpoWidgets"' > "$OUT/app-log.txt" 2>&1 & LOGP=$!

echo "::group::Waiting for the test accounts"
"$ACC" wait || { echo "Accounts not ready"; exit 1; }
"$ACC" pair || { echo "Pairing failed"; exit 1; }
CID=$(as b GET '/rest/v1/couple_members?select=couple_id' | jq -r '.[0].couple_id')
BID=$(as b GET '/auth/v1/user' | jq -r .id); AID=$(as a GET '/auth/v1/user' | jq -r .id)
now=$(TZ=Asia/Tokyo date +%H); SLEEP_S=$(printf '%02d:00' $(( (10#$now + 23) % 24 ))); SLEEP_E=$(printf '%02d:00' $(( (10#$now + 2) % 24 )))
echo "couple $CID, Bo asleep $SLEEP_S to $SLEEP_E Tokyo time"
echo "::endgroup::"

. "${RUNNER_TEMP:-/tmp}/ios-accounts.env"
EA="farbeat.app+iostest-a@gmail.com"; EB="farbeat.app+iostest-b@gmail.com"
flow log-in log-in.yaml -e EMAIL="$EA" -e PASSWORD="$PW_A"
flow main main.yaml -e EMAIL_A="$EA" -e PW_A="$PW_A" -e EMAIL_B="$EB" -e PW_B="$PW_B" \
  -e SUPA_URL="$SUPA_URL" -e SUPA_KEY="$SUPA_KEY" -e CID="$CID" -e AID="$AID" -e BID="$BID" -e SLEEP_S="$SLEEP_S" -e SLEEP_E="$SLEEP_E"
unset PW_A PW_B
xcrun simctl ui "$UDID" content_size accessibility-medium || true
flow large-text large-text.yaml
xcrun simctl ui "$UDID" content_size large || true
# Distance widget on the Home Screen (best effort: the Home Screen editor needs long presses).
flow widget add-distance-widget.yaml
xcrun simctl io "$UDID" screenshot "$OUT/shots/zz-home-screen-end.png" >/dev/null 2>&1

echo "::group::Pictures"
find "$OUT" -name '*.png' | sort | while read -r f; do
  n="$(basename "$f" .png)"
  sips -Z 540 -s format jpeg -s formatOptions 70 "$f" --out "$OUT/shots/$n.jpg" >/dev/null 2>&1 || continue
  base64 -b 3000 -i "$OUT/shots/$n.jpg" | awk -v n="$n" '{print "SHOT|" n "|" NR "|" $0}'
done
echo "::endgroup::"
kill $LOGP 2>/dev/null || true
echo "::group::App errors"; tail -150 "$OUT/app-log.txt"; echo "::endgroup::"
echo "::group::Crash reports"; ls ~/Library/Logs/DiagnosticReports 2>/dev/null | grep -i -E "farbeat|quickheart|expowidget" || echo "(none)"; echo "::endgroup::"
exit $fail
