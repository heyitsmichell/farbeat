# Farbeat

A long-distance couples app (iOS + Android): ambient presence, a daily prompt and native widgets for both partners. **One subscription covers both.**

Project docs (handoff, research, architecture, progress log) live in `docs/`, which is kept locally and git-ignored.

## Quick start (local)

```bash
cd app && npm install                       # applies patches/ via patch-package
cd .. && npx supabase@3.4.0 start           # Docker required; Mailpit at :54324 receives login codes
npx supabase@3.4.0 db reset                 # migrations + seed
cp app/.env.example app/.env.local          # fill URL + anon key from `npx supabase@3.4.0 status`
cd app && npx expo run:android              # or: npx expo run:ios (Mac) — Expo Go is NOT supported
npx expo start --dev-client
```

Run the checks:

```bash
cd app && npx tsc --noEmit && npx jest && npm run contrast   # tsc · Jest 40 · contrast
cd ../supabase/functions && deno test -A                     # Deno 28
cd ../.. && npx supabase@3.4.0 test db                       # pgTAP 226 (local stack must be running)
```

## Layout
- `app/`: Expo SDK 58 app, native modules (`modules/`), iOS Quick Heart widget extension (`targets/`)
- `supabase/`: migrations, pgTAP tests, Edge Functions
- `docs/` (local only, git-ignored): research, architecture, ADRs, contracts, progress log, handoff
