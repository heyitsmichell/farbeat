# Farbeat

A long-distance couples app for iOS and Android: the partner's sky (time, weather, day part), hearts, a daily prompt, letters, songs, live drawing and home-screen widgets on both platforms. **One subscription (Farbeat Pro) covers both partners.**

Built with Expo SDK 58 (React Native 0.88), Supabase (Postgres + RLS, Edge Functions, Realtime, pg_cron) and RevenueCat.

Project docs (handoff, history, QA log, research, architecture) live in `docs/`, which is local only and git-ignored. Start with `docs/HANDOFF.md`.

## Quick start (local stack)

```bash
cd app && npm install                  # postinstall applies patches/ (patch-package)
cd .. && npx supabase start            # Docker required; Mailpit at http://127.0.0.1:54324 receives login codes
npx supabase db reset                  # 34 migrations + seed
cp app/.env.example app/.env.local     # fill the URL + anon key from `npx supabase status`
                                       # Android emulator: use http://10.0.2.2:54321
cd app && npx expo run:android         # or npx expo run:ios on a Mac. Expo Go is NOT supported (custom native code)
npx expo start --dev-client
```

For the hosted project, CLI 3.5 needs `--remote` (`npx supabase db push --remote`, `npx supabase db query --remote ...`); without it the CLI targets the local stack.

## Checks

```bash
cd app && npx tsc --noEmit && npx jest && npm run contrast   # tsc · Jest 29 suites / 631 · contrast >= 4.5:1
cd ../supabase/functions && deno test -A                     # Deno 58
cd ../.. && npx supabase test db                             # pgTAP 28 files / 1147 (local stack running)
```

There is no CI; run them all before committing.

## Layout
- `app/`: Expo app. Entry `index.ts` (loads background tasks, then expo-router). Screens in `app/app/`, logic in `app/src/`, native modules in `app/modules/` (widgets, haptics, fold state), iOS widget extension in `app/targets/quick-heart/`, config plugins in `app/plugins/`.
- `supabase/`: `migrations/` (34), `tests/` (pgTAP), `functions/` (8 Edge Functions + Deno tests).
- `docs/` (local only): `HANDOFF.md` (current state, rules, open work), `HISTORY.md`, `qa/` (issue log), research, security, ADRs, contracts.
