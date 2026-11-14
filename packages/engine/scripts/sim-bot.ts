// Shared by the simulations. A bot that plays deck-mode levels the way a
// careful player would (hold out for 3-4 tile words, discard tiles that fit no
// good word), plus a Monte Carlo estimate of how useful each tile in a deck is.
// Everything goes through the real reducers, so scoring, relics and bosses
// behave exactly as in the game.
import {
  deckRunReducer,
  handLevelReducer,
  handWordPaths,
  scoreHandWord,
  tilePoints,
  type DeckRunContext,
  type DeckRunState,
  type Dictionary,
  type HandLevelAction,
  type HandLevelState,
  type Rng,
  type Tile,
} from "../src";

export interface HandOption {
  tileIds: number[];
  word: string;
  score: number;
}

/**
 * Words the bot weighs per tile order. Wild tiles can spell thousands of words
 * per order; a sample is enough, since only relics make one wild word score
 * differently from another, and the game itself plays the best one.
 */
const WILD_WORDS_PER_PATH = 25;

/** Every word the visible tiles in hand can spell, each with its best-scoring tile order. Wild tiles count as any letters. */
export function handOptions(level: HandLevelState, dict: Dictionary): HandOption[] {
  // Face-down tiles are unknown to a real player, so the bot can't plan around them.
  const visible = level.hand.filter((id) => !level.hidden.includes(id));
  const best = new Map<string, HandOption>();
  for (const { tileIds, words } of handWordPaths(level.tiles, visible, dict, level.config.tileMult.length - 1, WILD_WORDS_PER_PATH)) {
    if (level.boss === "no-singles" && tileIds.length === 1) continue;
    for (const word of words) {
      const score = scoreHandWord(level, tileIds, word).score.total;
      const prev = best.get(word);
      if (!prev || score > prev.score) best.set(word, { tileIds, word, score });
    }
  }
  return [...best.values()];
}

const select = (ids: readonly number[]): HandLevelAction[] => ids.map((tileId) => ({ type: "select", tileId }));

/**
 * The bot's next move as a list of actions, or null when it is stuck: no word
 * in hand and no discards left. (The game has no way to lose from that
 * position, so the simulations treat it as a loss.)
 */
export function nextMove(level: HandLevelState, dict: Dictionary): HandLevelAction[] | null {
  const opts = handOptions(level, dict);
  const top = opts.reduce<HandOption | null>((a, b) => (!a || b.score > a.score ? b : a), null);
  const canDiscard = level.discardsLeft > 0;

  // Take a big word now; with small words only, discarding to fish for better ones is free while discards last.
  if (top && (top.tileIds.length >= 3 || !canDiscard)) return [...select(top.tileIds), { type: "play" }];
  if (!canDiscard) return null;

  // Keep the tiles that sit in the best words; throw away the rest.
  const useful = new Map<number, number>();
  for (const o of opts) for (const id of o.tileIds) useful.set(id, Math.max(useful.get(id) ?? 0, o.score));
  const ranked = [...level.hand].sort((a, b) => (useful.get(a) ?? 0) - (useful.get(b) ?? 0) || a - b);
  return [...select(ranked.slice(0, level.config.discardSize)), { type: "discard" }];
}

/** Plays a level to its end with `apply` running each action. Returns whether the bot got stuck. */
function drive<S>(
  state: S,
  isPlaying: (s: S) => boolean,
  level: (s: S) => HandLevelState,
  dict: Dictionary,
  apply: (s: S, a: HandLevelAction) => S,
): { state: S; stuck: boolean } {
  for (let guard = 0; guard < 200 && isPlaying(state); guard++) {
    const before = level(state);
    const move = nextMove(before, dict);
    if (!move) return { state, stuck: true };
    for (const action of move) state = apply(state, action);
    const after = level(state);
    // A rejected move changes nothing; bail out rather than spin.
    if (isPlaying(state) && after.playsLeft === before.playsLeft && after.discardsLeft === before.discardsLeft) {
      return { state, stuck: true };
    }
  }
  return { state, stuck: false };
}

export function playLevel(level: HandLevelState, dict: Dictionary) {
  const r = drive(
    level,
    (s) => s.status === "playing",
    (s) => s,
    dict,
    (s, a) => handLevelReducer(s, a, dict),
  );
  return { level: r.state, stuck: r.stuck };
}

export function playRunLevel(run: DeckRunState, ctx: DeckRunContext) {
  const r = drive(
    run,
    (s) => s.phase === "level",
    (s) => s.level,
    ctx.dict,
    (s, action) => deckRunReducer(s, { type: "level", action }, ctx),
  );
  // The engine now ends a dead level itself, so the bot rarely sees it first.
  return { run: r.state, stuck: r.stuck || r.state.level.stuck === true };
}

// ---------- tile usefulness ----------

const MULT = [0, 1, 2, 3, 4];

/** A tile's points with its upgrade priced in, for quick scoring without relics. */
const modPoints = (t: Tile) => tilePoints(t) * (t.mod === "gold" ? 2 : 1) + (t.mod === "glass" ? 3 : 0);

/**
 * How useful each tile is in `deck`: deal many random hands, and credit every
 * tile that sits in one of the three best words of its hand, then divide by how
 * often the tile was dealt. Plays the role of a player's gut feeling for which
 * tiles are dead weight.
 */
export function tileUsefulness(
  deck: readonly Tile[],
  dict: Dictionary,
  opts: { handSize: number; samples: number; rng: Rng },
): Map<number, number> {
  const ids = deck.map((t) => t.id);
  const byId = new Map(deck.map((t) => [t.id, t]));
  const tilesById = Object.fromEntries(deck.map((t) => [t.id, t]));
  const appear = new Map<number, number>();
  const credit = new Map<number, number>();

  for (let s = 0; s < opts.samples; s++) {
    const hand = opts.rng.shuffle(ids).slice(0, opts.handSize);
    // Without relics a word's score doesn't depend on which word a wild tile becomes, so one word per order will do.
    const best = new Map<string, { ids: number[]; score: number }>();
    for (const { tileIds, words } of handWordPaths(tilesById, hand, dict, 4, 1)) {
      const score = tileIds.reduce((n, id) => n + modPoints(byId.get(id)!), 0) * MULT[tileIds.length]!;
      const prev = best.get(words[0]!);
      if (!prev || score > prev.score) best.set(words[0]!, { ids: tileIds, score });
    }
    const options = [...best.values()];
    options.sort((a, b) => b.score - a.score);
    for (const id of hand) appear.set(id, (appear.get(id) ?? 0) + 1);
    for (const o of options.slice(0, 3)) for (const id of o.ids) credit.set(id, (credit.get(id) ?? 0) + o.score);
  }

  const out = new Map<number, number>();
  for (const id of ids) out.set(id, (credit.get(id) ?? 0) / Math.max(1, appear.get(id) ?? 0));
  return out;
}

export type ThinStrategy = "smart" | "random";

/** Ids of the `n` tiles to cut: the least useful ("smart") or random ones. */
export function tilesToCut(
  deck: readonly Tile[],
  n: number,
  strategy: ThinStrategy,
  dict: Dictionary,
  opts: { handSize: number; samples: number; rng: Rng; usefulness?: Map<number, number> },
): Set<number> {
  if (strategy === "random") return new Set(opts.rng.shuffle(deck.map((t) => t.id)).slice(0, n));
  const u = opts.usefulness ?? tileUsefulness(deck, dict, opts);
  const order = deck.map((t) => t.id).sort((a, b) => (u.get(a) ?? 0) - (u.get(b) ?? 0) || a - b);
  return new Set(order.slice(0, n));
}

export function median(values: readonly number[]): number {
  return percentile(values, 50);
}

export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]!;
}

export const mean = (values: readonly number[]) => values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);
