# Word Roguelike

A browser word roguelike. You build a deck of letter-fragment tiles, draw a hand and spell words to hit a target score each level, then buy tiles, upgrades, relics, packs and consumables in the shop between levels. The game is a public website (Vercel + Neon Postgres); offline play is secondary. See README.md for the full rules and deploy steps.

**Deck mode is the only mode.** The old board mode has been removed; all balancing assumes deck play. Don't reintroduce board-mode code or terms.

## Layout (npm workspaces)

- `packages/engine` (`@wr/engine`): pure TypeScript game logic, no DOM or I/O. Reducers live in `src/deck/` (`level.ts`, `run.ts`, `shop.ts`, `daily.ts`, `hand-words.ts`, `deck.ts`), with shared content in `src/relics.ts`, `src/bosses.ts`, `src/scoring.ts` and `src/fragments.ts`. Simulation bots are in `scripts/`.
- `packages/words` (`@wr/words`): builds the dictionary and the target-word list into `data/` (`accept.txt`, `common.txt`, `targets.json`, `meta.json`). The blocklist is `data/blocklist.txt` plus naughty-words plus the obscenity matcher.
- `apps/web` (`@wr/web`): Next.js 16 (Turbopack), Zustand, Tailwind 4, IndexedDB via idb.
  - `src/game/`: the UI. `DeckRunScreen.tsx`, `DeckShopView.tsx` and `RunChrome.tsx` are the main screens; `store.ts` holds the state.
  - `src/persistence/`: local saves.
  - `src/server/` and `src/app/api/`: the daily-run backend.
  - `db/schema.sql`: the database schema.

## Commands (run from the repo root)

- `npm test`: vitest for every package.
- `npm run typecheck`: tsc for the engine, words and web packages.
- `npm run dev`: the web dev server on port 3000. In the browser pane, use `preview_start` with the name `web`.
- `npm run words:build`: rebuild the word data. This changes `dictVersion`.
- `npm run thin:sim -w @wr/engine`: the deck-thinning and economy simulation, run across a worker pool (`--workers N`).
- `npm run hand:sim -w @wr/engine`: the hand simulation.
- `npm run db:migrate`: apply `apps/web/db/schema.sql` to `DATABASE_URL`.

Run `npm test` and `npm run typecheck` before committing.

## Rules that must hold

- **Determinism.** A run is fully determined by its seed and its list of actions. All randomness goes through `createRng(...parts)` from the engine, never `Math.random`, `Date.now`, or the iteration order of anything unordered. The daily-run server replays the action log to verify each score, so any nondeterminism breaks ranking.
- **`RULES_VERSION`** (`packages/engine/src/deck/daily.ts`): bump it whenever a change alters scoring, content or how a replay plays out. Each day locks in its rules and dictionary versions, so runs replayed under other rules are stored but unranked.
- **Old saves must still load.** Keep stored field names, for example `Reward.submissionsLeft`. Use `relicName()` for relic ids that may be retired, rather than `getRelic`, which throws.
- **The server is secret-free in the repo.** `DAILY_SEED_SECRET` and `DATABASE_URL` live only in Vercel env vars. When `DATABASE_URL` is unset, the server falls back to an in-memory store, which is what local dev uses.
- **Balance philosophy:** the goal isn't a target win rate. Every choice should be meaningful and come with a trade-off. When tuning, use the sims to check that no option is strictly dominant, rather than to hit a number.

## Testing in the browser

The user plays real runs at `http://localhost:3000` in the browser pane, and IndexedDB is per origin. **Never edit or reset that origin's save, or reload it while they're playing.** Test instead in a separate origin with its own storage, such as `http://check.localhost:3000`. Next blocks unknown dev origins, so add the origin to `allowedDevOrigins` in `apps/web/next.config.ts` temporarily, and revert that before committing.

## Git

- The repo is public at github.com/Marck-V/WordRoguelike, and the working branch is `master`.
- Commit only when asked.
