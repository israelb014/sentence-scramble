# Sentence Scramble

Put the scrambled words of an English sentence back in order. A PWA – installs from Chrome, works offline.

**Play:** https://israelb014.github.io/sentence-scramble/

- **Solo** – 10 sentences, easy / medium / hard, ring timer per sentence.
- **Practice** – no timer, unlimited hints, no score.
- **Play with friends** – live rooms for 2–5 players with a 4-letter code (Supabase Realtime Broadcast + Presence, no database tables). Invite links open the room: `?room=ABCD`.
- English interface by default, Hebrew (RTL) in Settings. Sentences are always English.
- 600 bundled sentences (`data/`), each with a Hebrew translation and every accepted word order.

## Scoring
Base points easy 100 / medium 200 / hard 300, plus a speed bonus of up to the same amount (by time left), −25 per wrong check, −40 per hint, minimum 10 for a solved sentence. Time out = 0.

## Develop
```
npm ci
npm run dev        # http://localhost:4391
npm test           # bank + game logic
npm run build      # dist/ + dist/sw.js (new version every build)
node tests/e2e.mjs [--live-mp]   # Chrome QA on the build; --live-mp also plays a real Supabase room
```
Every push to `main` runs the tests and deploys to GitHub Pages. Every deploy changes the service-worker version, and open apps show an "Update" banner.

`ibfix/scramble/` is the short link `ib-fix.com/scramble` (PHP redirect), deployed by `.github/workflows/ibfix.yml` over FTPS when the `IBFIX_FTP_USERNAME` / `IBFIX_FTP_PASSWORD` secrets exist.

Crash reports: browser → `ibfix/scramble/crash.php` (relay on ib-fix.com) → ntfy topic in `config/crash.json`. ntfy.sh blocks posts sent straight from browsers. No names or room codes are sent.
