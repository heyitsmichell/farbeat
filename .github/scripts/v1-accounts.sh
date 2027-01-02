#!/usr/bin/env bash
# Throwaway people for the version 1.0.0 test, made through the public sign-up of the live project: one set per run,
# phone and group. Passwords are made here, hidden in the log (add-mask) and kept only in a file in the runner's temp
# folder. Their emails are confirmed from the database side while this waits; they are deleted after the test, by id.
# Usage: v1-accounts.sh signup <people> | wait <people> | pair       (people: letters a to d, e.g. "a b")
set -uo pipefail
: "${SUPA_URL:?}" "${SUPA_KEY:?}" "${PLATFORM:?}" "${GROUP:?}" "${TEST_TAG:?}"
STATE="${RUNNER_TEMP:-/tmp}/v1-accounts.env"
email() { echo "farbeat.app+v1${PLATFORM}${GROUP}-${TEST_TAG}-$1@gmail.com"; }
api() { # api <METHOD> <path> <bearer> [json]
  local m="$1" p="$2" tok="$3" body="${4:-}"
  if [ -n "$body" ]; then
    curl -sS -X "$m" "$SUPA_URL$p" -H "apikey: $SUPA_KEY" -H "Authorization: Bearer $tok" -H "Content-Type: application/json" -H "Prefer: return=representation" --data "$body"
  else curl -sS -X "$m" "$SUPA_URL$p" -H "apikey: $SUPA_KEY" -H "Authorization: Bearer $tok"; fi
}
pw() { . "$STATE"; local v="PW_$(echo "$1" | tr a-z A-Z)"; echo "${!v}"; }
token() { api POST "/auth/v1/token?grant_type=password" "$SUPA_KEY" "$(jq -nc --arg e "$(email "$1")" --arg p "$(pw "$1")" '{email:$e,password:$p}')" | jq -r '.access_token // empty'; }
cmd="${1:-}"; shift || true
case "$cmd" in
  passwords) # for everyone, also the person who signs up in the app itself
    umask 077; : > "$STATE"
    for w in A B C D; do p="$(openssl rand -hex 16)Aa1!"; echo "::add-mask::$p"; printf 'PW_%s=%q\n' "$w" "$p" >> "$STATE"; done ;;
  signup)
    for w in "$@"; do
      r=$(api POST /auth/v1/signup "$SUPA_KEY" "$(jq -nc --arg e "$(email "$w")" --arg p "$(pw "$w")" '{email:$e,password:$p}')")
      echo "Sign-up $(email "$w"): $(echo "$r" | jq -c '{id: (.id // .user.id), error: (.error_code // .msg // .error // null)}')"
    done ;;
  wait)  # until all can sign in, up to 40 minutes
    for i in $(seq 1 240); do
      good=1; for w in "$@"; do [ -n "$(token "$w")" ] || good=0; done
      [ $good = 1 ] && { echo "All test people can sign in (after $i tries)."; exit 0; }
      sleep 10
    done
    echo "The test people never became usable."; exit 1 ;;
  pair)
    ta=$(token a); tb=$(token b)
    ida=$(api GET /auth/v1/user "$ta" | jq -r .id); idb=$(api GET /auth/v1/user "$tb" | jq -r .id); echo "A: $ida  B: $idb"
    api PATCH "/rest/v1/profiles?id=eq.$ida" "$ta" '{"display_name":"Test Ada","timezone":"Asia/Singapore"}' | jq -c '.[0] | {display_name,timezone}'
    api PATCH "/rest/v1/profiles?id=eq.$idb" "$tb" '{"display_name":"Test Bo","timezone":"Asia/Tokyo"}' | jq -c '.[0] | {display_name,timezone}'
    code=$(api POST /rest/v1/rpc/create_invite "$ta" '{}' | jq -r 'if type=="array" then .[0].invite_code else .invite_code end')
    [ -n "$code" ] && [ "$code" != null ] || { echo "No invite"; exit 1; }
    echo "::add-mask::$code"
    j=$(api POST /rest/v1/rpc/join_couple_by_code "$tb" "$(jq -nc --arg c "$code" '{p_code:$c}')"); echo "Joined couple: $j"; [ "$j" != null ] || exit 1 ;;
  *) echo "unknown command"; exit 2 ;;
esac
