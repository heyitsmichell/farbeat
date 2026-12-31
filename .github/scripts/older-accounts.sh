#!/usr/bin/env bash
# Test people for the older-fixes check, made through the public sign-up of the live project:
# Test Ada (a) and Test Bo (b) become a couple; Test Cy (c) stays unpaired (QA-P2-177).
# Each password is made here, hidden in the log (add-mask) and kept only in a file in the runner's temp
# folder for this run. The accounts are deleted after the test from the database (not from here).
# Emails: farbeat.app+old<PLATFORM>-<run id>-a/b/c@gmail.com (PLATFORM is "and" or "ios").
# Usage: older-accounts.sh signup | wait | pair | setup | as <a|b|c> <METHOD> <path> [json] | email <a|b|c>
set -uo pipefail
: "${SUPA_URL:?}" "${SUPA_KEY:?}" "${TEST_TAG:?}" "${PLATFORM:?}"
STATE="${RUNNER_TEMP:-/tmp}/older-accounts.env"
email() { echo "farbeat.app+old${PLATFORM}-${TEST_TAG}-$1@gmail.com"; }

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
load() { # shellcheck disable=SC1090
  . "$STATE"; }
pw() { load; case "$1" in a) echo "$PW_A";; b) echo "$PW_B";; c) echo "$PW_C";; esac; }

case "${1:-}" in
  signup)
    PW_A="$(openssl rand -hex 16)Aa1!"; PW_B="$(openssl rand -hex 16)Aa1!"; PW_C="$(openssl rand -hex 16)Aa1!"
    echo "::add-mask::$PW_A"; echo "::add-mask::$PW_B"; echo "::add-mask::$PW_C"
    umask 077; printf 'PW_A=%q\nPW_B=%q\nPW_C=%q\n' "$PW_A" "$PW_B" "$PW_C" > "$STATE"
    for who in a b c; do
      r=$(api POST /auth/v1/signup "$SUPA_KEY" "$(jq -nc --arg e "$(email $who)" --arg p "$(pw $who)" '{email:$e,password:$p}')")
      echo "Sign-up $who $(email $who): $(echo "$r" | jq -c '{id: (.id // .user.id), confirmed: (.email_confirmed_at // .user.email_confirmed_at), error: (.error_code // .msg // .error // null)}')"
    done
    ;;
  wait)  # waits until all three can sign in (their emails are confirmed from the database side), up to 40 minutes
    for i in $(seq 1 240); do
      ok=1
      for who in a b c; do [ -n "$(token "$(email $who)" "$(pw $who)")" ] || ok=0; done
      if [ $ok = 1 ]; then echo "All three test accounts can sign in (after ${i} tries)."; exit 0; fi
      sleep 10
    done
    echo "The test accounts never became usable."; exit 1
    ;;
  pair)
    ta=$(token "$(email a)" "$(pw a)"); tb=$(token "$(email b)" "$(pw b)"); tc=$(token "$(email c)" "$(pw c)")
    ida=$(api GET /auth/v1/user "$ta" | jq -r .id); idb=$(api GET /auth/v1/user "$tb" | jq -r .id); idc=$(api GET /auth/v1/user "$tc" | jq -r .id)
    echo "A: $ida  B: $idb  C: $idc"
    # Bo has no city (QA-P2-178) and sleeps at a time that is not now in Tokyo.
    api PATCH "/rest/v1/profiles?id=eq.$ida" "$ta" '{"display_name":"Test Ada","timezone":"Asia/Singapore"}' | jq -c '.[0] | {display_name,timezone,weather_lat}'
    api PATCH "/rest/v1/profiles?id=eq.$idb" "$tb" '{"display_name":"Test Bo","timezone":"Asia/Tokyo","sleep_start":"12:00","sleep_end":"13:00"}' | jq -c '.[0] | {display_name,timezone,sleep_start,sleep_end,weather_lat}'
    api PATCH "/rest/v1/profiles?id=eq.$idc" "$tc" '{"display_name":"Test Cy","timezone":"Asia/Singapore"}' | jq -c '.[0] | {display_name,timezone}'
    inv=$(api POST /rest/v1/rpc/create_invite "$ta" '{}')
    code=$(echo "$inv" | jq -r 'if type=="array" then .[0].invite_code else .invite_code end')
    [ -n "$code" ] && [ "$code" != null ] || { echo "No invite: $inv"; exit 1; }
    echo "::add-mask::$code"
    j=$(api POST /rest/v1/rpc/join_couple_by_code "$tb" "$(jq -nc --arg c "$code" '{p_code:$c}')")
    echo "Joined couple: $j"
    [ "$j" != null ] || exit 1
    ;;
  setup) # what the checks need, made through the API as the couple, then a wait for the ended hunt
    uuid() { cat /proc/sys/kernel/random/uuid 2>/dev/null || uuidgen | tr A-Z a-z; }
    ta=$(token "$(email a)" "$(pw a)"); tb=$(token "$(email b)" "$(pw b)")
    aid=$(api GET /auth/v1/user "$ta" | jq -r .id); bid=$(api GET /auth/v1/user "$tb" | jq -r .id)
    cid=$(api GET '/rest/v1/couple_members?select=couple_id&left_at=is.null' "$ta" | jq -r '.[0].couple_id')
    echo "couple $cid"
    # QA-E15: Bo asks a Guess my answer question.
    qid=$(api GET '/rest/v1/game_questions?select=id&limit=1' "$tb" | jq -r '.[0].id')
    echo "guess round: $(api POST /rest/v1/rpc/start_guess_round "$tb" "$(jq -nc --arg id "$(uuid)" --arg q "$qid" '{p_client_id:$id,p_question_id:$q,p_custom:null,p_options:null,p_choice:0}')")"
    # QA-C07: both answer today's question, so it is revealed.
    cp=$(api POST /rest/v1/rpc/ensure_today_prompt "$ta" '{}' | jq -r 'if type=="array" then .[0].couple_prompt_id else .couple_prompt_id end')
    for who in a b; do
      if [ $who = a ]; then t=$ta; u=$aid; else t=$tb; u=$bid; fi
      api POST /rest/v1/prompt_responses "$t" "$(jq -nc --arg id "$(uuid)" --arg cp "$cp" --arg c "$cid" --arg u "$u" --arg w "$who" '{id:$id,couple_prompt_id:$cp,couple_id:$c,user_id:$u,body:("Test answer from " + $w)}')" | jq -c 'if type=="array" then .[0] | {id, user_id} else . end'
    done
    # QA-P2-289: a scavenger hunt from Bo whose time ran out 3 days ago. Starting one needs Pro, so the row
    # is added from the database side (test data for this couple) while this waits, up to 25 minutes.
    echo "Waiting for the ended hunt (added from the database side)"
    for i in $(seq 1 150); do
      h=$(api GET '/rest/v1/games?select=id,status,state&kind=eq.hunt' "$ta" | jq -c '.[0] // empty' 2>/dev/null)
      if [ -n "$h" ]; then echo "hunt: $h"; exit 0; fi
      sleep 10
    done
    echo "No hunt came; the hunt check will fail."
    ;;
  as)    # as <a|b|c> <METHOD> <path> [json]: one API call as that test person; prints the answer
    t=$(token "$(email "$2")" "$(pw "$2")")
    shift 2
    api "$1" "$2" "$t" "${3:-}"; echo
    ;;
  email) email "$2" ;;
  *) echo "unknown command"; exit 2 ;;
esac
