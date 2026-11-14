# Word Roguelike (working title)

A browser word game with a roguelike run structure. Each board is 20 word-fragment tiles built from five hidden words. Chain 1–4 tiles into words to hit a score target before your submissions run out. Clear levels to earn coins, buy relics and tile upgrades between levels, and survive eight rounds of small, big and boss levels.

Single-player runs entirely in the browser: boards, scoring and saves need no server. The daily run has a leaderboard: the server replays each player's run with the same engine to score it. Head-to-head is planned.

## Getting started

Requires Node 24+.

```bash
npm install
npm run dev          # http://localhost:3000
```

| Command | What it does |
|---|---|
| `npm run dev` | Copies word data into the web app and starts Next.js |
| `npm test` | Runs all Vitest suites (engine, persistence) |
| `npm run typecheck` | Type-checks every package |
| `npm run words:build` | Rebuilds the word lists and target splits in `packages/words/data` |
| `npm run board:report -- 1000 5` | Generates 1,000 boards, prints quality and timing stats, and shows 5 sample boards |
| `npm run db:migrate` | Creates the leaderboard tables in the database at `DATABASE_URL` |

Add `?seed=anything` to the URL to replay a specific run, e.g. for bug reports.

## Architecture

```
packages/
  words/    Build-time scripts that produce the word data (committed in data/)
  engine/   Pure TypeScript game rules: no React, no DOM, no I/O
apps/
  web/      Next.js app: UI, local saves, sound, and the daily-run API (src/server, src/app/api)
```

**The engine is the single source of truth for rules.** Everything is a pure function of state and action:

- `generateBoard(dict, targets, { seed, round, level, rerollCount })` builds a board.
- `levelReducer(level, action, dict)` handles selecting tiles, submitting words, scoring and win/lose.
- `runReducer(run, action, ctx)` handles rounds, rewards, the shop, consumables and boss levels.

Because of this, the same seed and the same list of actions always produce the same run. The daily run relies on that: the server replays a player's actions with this same engine and computes the official score itself.

The web app holds the run in a Zustand store, sends each action through `runReducer`, and auto-saves the result.

### Scoring

A word scores `(base + bonus) × mult`:

- **Base** is 1, 2, 4 or 8 for 1–4 tiles. Gold tiles double it.
- **Bonus**: +8 for spelling a hidden word with its own four tiles, +6 per glass tile, −4 per cursed tile.
- **Relics** are data definitions with optional hooks (`onLevelStart`, `onWordScored`, `onLevelEnd`) in `packages/engine/src/relics.ts`. Their effects apply in a fixed order: base multipliers, then flat bonuses, then added mult, then multiplied mult. Within each step, relics apply in slot order.
- Every score comes with a step-by-step breakdown. The UI uses it to show which relics fired.

To add a relic, add an entry to `RELICS` and a test case in `packages/engine/test/relics.test.ts`.

## Board generation

The hard part of the game is splitting words into tiles so that tiles from *different* hidden words combine into extra words. Splitting each word on its own produces boards where the only good play is finding the five hidden words.

**At build time** (`packages/words`):

1. **Word lists** come from SCOWL via `wordlist-english`: `accept.txt` (about 76k words, what players may submit) and `common.txt` (about 39k everyday words, used for targets and for weighting).
2. **Fragment value:** every common word can be cut into 1–4 fragments of 2–4 letters in several ways. Counting every cut equally over-credits arbitrary chunks (`ng` would beat `ing`). Instead, an EM-fitted unigram segmentation model spreads each word's credit across its splits by likelihood, so value concentrates on chunks that recur naturally (`ing`, `tion`, `er`).
3. **Candidate splits:** each target word (8–16 letters, at least 3 legal splits, not a plural) is scored on every legal 4-way split. The score sums the log of each fragment's value, plus extra weight on the weakest fragment so one junk chunk can't ride on three good ones. Each word keeps up to 8 varied candidates.

Offensive words never become targets: the build leaves out the LDNOOBW English list (via `naughty-words`), anything obscenity flags, and `data/blocklist.txt`. Players can still play those words if they find them.

The rules are strict: fragments are 2–4 letters, every fragment contains a vowel (`th`, `sk` and `ll` read as noise), and no fragment repeats within a word.

**At runtime** (`packages/engine/src/board`):

1. Pick 5 target words from the seed.
2. Enumerate every word the 20 tiles can form. A depth-first search over ordered tile sequences prunes as soon as the spelled string isn't a prefix of any word, which makes a board evaluation sub-millisecond.
3. Hill-climb: change one target's split at a time and keep the change if the board improves. The score rewards 15–40 extra words, words that use tiles from two or more hidden words, and tiles used in several words. Common words count more than obscure ones.
4. Hard constraints: every tile must appear in at least one extra word, all 20 fragments must be distinct, and no single tile may appear in more than 40% of the words. If these fail, the worst target is swapped for a new one.
5. Shuffle the tiles with the seed.

Over 10,000 boards (`npm run board:report`): no invalid boards, a median of 46 extra words of which 32 cross between hidden words, and a p95 generation time of 27 ms in Node.

Level targets are a share of the best plain score possible on that board from 8 words. The share rises each round and is scaled down for bosses whose rule removes options (single-use tiles, face-down tiles, cursed tiles).

## Saves and offline play

Single-player needs no account and no server calls after the page and word lists load.

- **Storage:** IndexedDB (via `idb`) holds the active run, run history, stats, settings and relic unlocks (`apps/web/src/persistence`).
- **Auto-save:** the run is saved after every action. A timed boss resumes with the time it had left.
- **Export/import:** Settings can export the whole save as JSON or import one. Imports are untrusted input, so every field is checked, unreadable parts are skipped with a warning, and saves from newer versions are rejected.
- **No storage:** if the browser refuses storage (some private modes), the game still runs and warns that progress won't be kept.

An installable PWA with a service worker is planned so the game also loads with no connection.

## Daily run

One deck-mode run per UTC day, the same for everyone, with a leaderboard.

- **Seed:** `HMAC(DAILY_SEED_SECRET, date)`, made on the server and handed out by `POST /api/daily/start`, so nobody can play tomorrow's run early. The starter deck is picked from the seed.
- **One try:** starting records an attempt; starting again resumes it. The browser keeps the run and every action that changed it, so a reload picks up where it left off.
- **Scoring:** when the run ends, the browser sends the action list. The server replays it (`replayDailyRun` in `packages/engine/src/deck/daily.ts`), and only a finished run counts. Ranking is levels cleared, then total score, then who finished first.
- **No time-limit boss:** the server can't check a player's clock, so the daily leaves that boss out.
- **Rule changes:** each day locks in `RULES_VERSION` (bump it in `daily.ts` whenever scoring, targets, the shop, relics or tiles change) and the dictionary version when its first player starts. Runs replayed under other rules are stored but not ranked, so ship rule changes just after 00:00 UTC.
- **Players** are anonymous: the browser keeps a random id and a secret token, and the server stores only a hash of the token. Names are 3–16 characters and are checked with [obscenity](https://github.com/jo3-l/obscenity)'s English set, which sees through leetspeak and spacing but lets innocent names like "Cassandra" through (`apps/web/src/server/names.ts`).
- **Known limits:** the run state lives in the browser, so someone using devtools can see the draw order and face-down tiles. Clearing browser data gives a new identity.

Without `DATABASE_URL`, the API uses an in-memory store, so `npm run dev` works with no database (the leaderboard resets when the server restarts).

### Deploying (Vercel + Neon)

1. Push the repo to GitHub and import it on Vercel with **Root Directory** `apps/web`.
2. Add the Neon Postgres integration from the Vercel marketplace. It sets `DATABASE_URL`.
3. Add an environment variable `DAILY_SEED_SECRET` set to a long random string (e.g. `openssl rand -base64 32`). Never change it, or past days' seeds change.
4. Create the tables once: `DATABASE_URL=... npm run db:migrate`.

## Accessibility

- Every tile is a real button with a descriptive label (text, modifier, selection order). The tile grid and actions are fully keyboard operable: Tab and Enter to pick tiles, Enter to submit, Backspace to undo, Escape to clear.
- A screen-reader-only live region announces each result, since the visible score animates.
- All animation follows the OS "reduce motion" setting.
- Timed boss levels can have their countdown turned off in Settings.
- Sound effects are synthesized with Web Audio and can be muted from the run header or Settings.

## Roadmap

1. ~~Engine foundation~~ · 2. ~~Playable level~~ · 3. ~~Run loop~~ · 4. ~~Shop and relics~~ · 5. ~~Boss levels~~ · 6. ~~Local saves~~ · 7. Offline PWA · 8. ~~Polish~~ · 9. ~~Daily challenge~~ · 10. ~~Daily leaderboard~~ (not deployed yet) · 11. Head-to-head
