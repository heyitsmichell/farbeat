#!/usr/bin/env bash
# Test couple for the Mochi colours test on the iPhone simulator, made through the public sign-up of the live project.
# Same as mochi-accounts.sh on the branch mochi-emulator-test, with its own e-mail addresses.
# Each password is made here, hidden in the log (add-mask) and kept only in a file in the runner's temp
# folder for this run. The accounts are deleted after the test from the database (not from here).
# Usage: mochi-accounts.sh signup | wait | pair | as <a|b> <METHOD> <path> [json]
set -uo pipefail
: "${SUPA_URL:?}" "${SUPA_KEY:?}"
STATE="${RUNNER_TEMP:-/tmp}/ios-accounts.env"
# TEST_TAG (the run id) gives each run its own couple, so a run never waits on an earlier couple being deleted.
EMAIL_A="farbeat.app+iostest${TEST_TAG:+-$TEST_TAG}-a@gmail.com"
EMAIL_B="farbeat.app+iostest${TEST_TAG:+-$TEST_TAG}-b@gmail.com"

api() { # api <METHOD> <path> <bearer> [json]
  local m="$1" p="$2" tok="$3" body="${4:-}"
  if [ -n "$body" ]; then
    curl -sS -X "$m" "$SUPA_URL$p" -H "apikey: $SUPA_KEY" -H "Authorization: Bearer $tok" \
      -H "Content-Type: application/json" -H "Prefer: return=representation" --data "$body"
  else
    curl -sS -X "$m" "$SUPA_URL$p" -H "apikey: $SUPA_KEY" -H "Authorization: Bearer $tok"
  fi
}
token() { # token <email> <password> -> access token or empty
  api POST "/auth/v1/token?grant_type=password" "$SUPA_KEY" "$(jq -nc --arg e "$1" --arg p "$2" '{email:$e,password:$p}')" | jq -r '.access_token // empty'
}
# The passwords were masked for the whole job in the signup step, so nothing is printed here
# (an extra line would end up inside the answers the other commands print).
load() { # shellcheck disable=SC1090
  . "$STATE"; }

case "${1:-}" in
  signup)
    PW_A="$(openssl rand -hex 16)Aa1!"; PW_B="$(openssl rand -hex 16)Aa1!"
    echo "::add-mask::$PW_A"; echo "::add-mask::$PW_B"
    umask 077; printf 'PW_A=%q\nPW_B=%q\n' "$PW_A" "$PW_B" > "$STATE"
    for who in A B; do
      e="EMAIL_$who"; p="PW_$who"
      r=$(api POST /auth/v1/signup "$SUPA_KEY" "$(jq -nc --arg e "${!e}" --arg p "${!p}" '{email:$e,password:$p}')")
      echo "Sign-up $who: $(echo "$r" | jq -c '{id: (.id // .user.id), confirmed: (.email_confirmed_at // .user.email_confirmed_at), error: (.error_code // .msg // .error // null)}')"
    done
    ;;
  wait)  # waits until both can sign in (their emails are confirmed from the database side), up to 40 minutes
    load
    for i in $(seq 1 240); do
      ta=$(token "$EMAIL_A" "$PW_A"); tb=$(token "$EMAIL_B" "$PW_B")
      if [ -n "$ta" ] && [ -n "$tb" ]; then echo "Both test accounts can sign in (after ${i} tries)."; exit 0; fi
      sleep 10
    done
    echo "The test accounts never became usable."; exit 1
    ;;
  pair)
    load
    ta=$(token "$EMAIL_A" "$PW_A"); tb=$(token "$EMAIL_B" "$PW_B")
    ida=$(api GET /auth/v1/user "$ta" | jq -r .id); idb=$(api GET /auth/v1/user "$tb" | jq -r .id)
    echo "A: $ida  B: $idb"
    api PATCH "/rest/v1/profiles?id=eq.$ida" "$ta" '{"display_name":"Test Ada","timezone":"Asia/Singapore"}' | jq -c '.[0] | {display_name,timezone,sleep_start,sleep_end,mochi_colour}'
    api PATCH "/rest/v1/profiles?id=eq.$idb" "$tb" '{"display_name":"Test Bo","timezone":"Asia/Tokyo","sleep_start":"02:00","sleep_end":"04:00"}' | jq -c '.[0] | {display_name,timezone,sleep_start,sleep_end,mochi_colour}'
    inv=$(api POST /rest/v1/rpc/create_invite "$ta" '{}')
    code=$(echo "$inv" | jq -r 'if type=="array" then .[0].invite_code else .invite_code end')
    [ -n "$code" ] && [ "$code" != null ] || { echo "No invite: $inv"; exit 1; }
    echo "::add-mask::$code"
    j=$(api POST /rest/v1/rpc/join_couple_by_code "$tb" "$(jq -nc --arg c "$code" '{p_code:$c}')")
    echo "Joined couple: $j"
    [ "$j" != null ] || exit 1
    ;;
  as)    # as <a|b> <METHOD> <path> [json]: one API call as that test person; prints the answer
    load
    if [ "$2" = a ]; then t=$(token "$EMAIL_A" "$PW_A"); else t=$(token "$EMAIL_B" "$PW_B"); fi
    shift 2
    api "$1" "$2" "$t" "${3:-}"; echo
    ;;
  *) echo "unknown command"; exit 2 ;;
esac
