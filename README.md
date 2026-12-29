# Word Roguelike (working title)

A browser word game with a roguelike run structure. You build a deck of word-fragment tiles (`ing`, `re`, `tion`…), draw a hand of 8, and chain 1–4 tiles into words to hit a score target before your plays run out. Discard to fish for better tiles. Clear levels to earn coins, then shape your deck in the shop: buy tiles, packs, relics and consumables, or pay to cut tiles. Survive four rounds of small, big and boss levels.

Single-player runs entirely in the browser. The server verifies daily leaderboard scores and runs private two-player Classic Duels.

## Classic Duel

Choose **Head-to-head**, create a room and share its link or eight-character code. Use two different browser profiles when testing locally. Both players ready up and play independently from the same seed and starter deck. The timed boss is excluded. Most levels cleared wins, then highest total score. Equal results draw regardless of time.

The server applies each player's moves with the deck reducer. Opponents see progress every few seconds and can spectate after their own run ends. Disconnecting leaves the match open. Rejoin from recent duels in the same browser to resume from the last acknowledged move. Forfeiting awards the other player a win. Both rematch buttons lead to the same fresh room.

Run `npm run db:migrate` with the target database configured before deploying this update. The migration adds the duels table and indexes. Without a database, local rooms last only for the lifetime of the dev server.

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
| `npm run thin:sim -w @wr/engine` | Plays whole runs with a bot under different tile-removal rules and reports relic picks and coin income (`--runs`, `--workers`) |
| `npm run hand:sim -w @wr/engine` | Plays single levels from fragment decks to compare hand sizes and deck themes |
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

- `createDeckRun(ctx, seed, starterDeck)` builds the starter deck and deals the first level.
- `handLevelReducer(level, action, dict)` handles selecting tiles, playing and discarding, scoring and win/lose.
- `deckRunReducer(run, action, ctx)` handles rounds, rewards, the shop, tile cuts, consumables and boss levels.

Because of this, the same seed and the same list of actions always produce the same run. The daily run relies on that: the server replays a player's actions with this same engine and computes the official score itself.

The web app holds the run in a Zustand store, sends each action through `deckRunReducer`, and auto-saves the result.

### Scoring

A word scores `(base + bonus) × mult`:

- **Base** is the tiles' points: each tile is worth its letters' Scrabble values. Gold tiles count twice. Wild tiles stand for any letters but are worth 0.
- **Bonus**: +6 per glass tile (which then breaks half the time), −4 per cursed tile.
- **Mult** starts at the number of tiles (1–4).
- **Relics** are data definitions with optional hooks in `packages/engine/src/relics.ts`: scoring (`onWordScored`), level start and end, and economy hooks for coins earned in play, on reaching the shop, on cutting a tile and on buying. Their effects apply in a fixed order: base multipliers, then flat bonuses, then added mult, then multiplied mult. Within each step, relics apply in slot order.
- Every score comes with a step-by-step breakdown. The UI uses it to show which relics fired.

To add a relic, add an entry to `RELICS` and a test case in `packages/engine/test/relics.test.ts`.

## Word data and starter decks

Tiles are fragments cut from real words, so that fragments from different words recombine into new ones.

**At build time** (`packages/words`):

1. **Word lists** come from SCOWL via `wordlist-english`: `accept.txt` (about 76k words, what players may play) and `common.txt` (about 39k everyday words, used for targets and for weighting).
2. **Fragment value:** every common word can be cut into 1–4 fragments of 2–4 letters in several ways. Counting every cut equally over-credits arbitrary chunks (`ng` would beat `ing`). Instead, an EM-fitted unigram segmentation model spreads each word's credit across its splits by likelihood, so value concentrates on chunks that recur naturally (`ing`, `tion`, `er`).
3. **Target words and splits:** each target word (8–16 letters, at least 3 legal splits, not a plural) is scored on every legal 4-way split. The score sums the log of each fragment's value, plus extra weight on the weakest fragment so one junk chunk can't ride on three good ones. Each word keeps up to 8 varied candidates.

Offensive words never become targets: the build leaves out the LDNOOBW English list (via `naughty-words`), anything obscenity flags, and `data/blocklist.txt`. Players can still play those words if they find them.

The rules are strict (`FRAGMENT_RULES` in `packages/engine/src/fragments.ts`): fragments are 2–4 letters, every fragment contains a vowel (`th`, `sk` and `ll` read as noise), and no fragment repeats within a word.

**At runtime:** a starter deck is the best splits of 10 target words picked by its theme (e.g. -ing words for Gerund), 40 tiles in all; Grab Bag samples the most common fragments instead. Shop tiles and packs draw from the same fragment frequencies.

## Saves and offline play

Single-player needs no account and no server calls after the page and word lists load.

- **Storage:** IndexedDB (via `idb`) holds the active run, run history, stats, settings and relic unlocks (`apps/web/src/persistence`).
- **Auto-save:** the run is saved after every action. A timed boss resumes with the time it had left.
- **Export/import:** Settings can export the whole save as JSON or import one. Imports are untrusted input, so every field is checked, unreadable parts are skipped with a warning, and saves from newer versions are rejected.
- **No storage:** if the browser refuses storage (some private modes), the game still runs and warns that progress won't be kept.

An installable PWA with a service worker is planned so the game also loads with no connection.

## Daily run

One run per UTC day, the same for everyone, with a leaderboard.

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

- Every tile is a real button with a descriptive label (text, modifier, position in the word). The hand and actions are fully keyboard operable: Tab and Enter to pick tiles, Enter to play, D to discard, Backspace to undo, Escape to clear.
- A screen-reader-only live region announces each result, since the visible score animates.
- All animation follows the OS "reduce motion" setting.
- Timed boss levels can have their countdown turned off in Settings.
- Sound effects are synthesized with Web Audio and can be muted from the run header or Settings.

## Roadmap

1. ~~Engine foundation~~ · 2. ~~Playable level~~ · 3. ~~Run loop~~ · 4. ~~Shop and relics~~ · 5. ~~Boss levels~~ · 6. ~~Local saves~~ · 7. Offline PWA · 8. ~~Polish~~ · 9. ~~Daily challenge~~ · 10. ~~Daily leaderboard~~ (not deployed yet) · 11. ~~Classic Duel~~
