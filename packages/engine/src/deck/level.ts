// A deck-mode level: draw a hand of fragment tiles, then play words from it
// or discard to draw new tiles, and reach the target before plays run out.
// Played and discarded tiles leave the hand for the rest of the level.
import type { Dictionary } from "../dictionary";
import type { Tile } from "../board/types";
import { BOSS_PARAMS, type BossId } from "../bosses";
import { GLASS_BONUS } from "../items";
import { getRelic } from "../relics";
import { createRng, type Rng } from "../rng";
import { finishScore, type ScoreBreakdown, type ScoreStep } from "../scoring";
import { tilePoints } from "./deck";

/** Chance a glass tile breaks each time it is played. */
export const GLASS_BREAK_CHANCE = 0.5;

export interface HandLevelConfig {
  handSize: number;
  plays: number;
  discards: number;
  /** Most tiles one discard can throw away. */
  discardSize: number;
  /** Mult indexed by tiles in the word (index 0 unused). */
  tileMult: number[];
}

export const DEFAULT_HAND_LEVEL: HandLevelConfig = {
  handSize: 8,
  plays: 4,
  discards: 3,
  discardSize: 4,
  tileMult: [0, 1, 2, 3, 4],
};

export interface PlayedWord {
  word: string;
  tileIds: number[];
  score: ScoreBreakdown;
}

export type HandRejectReason = "empty" | "not-a-word" | "boss-rule" | "no-discards" | "too-many" | "level-over" | "no-peeks";

export interface HandLevelState {
  config: HandLevelConfig;
  boss: BossId | null;
  relics: string[];
  relicMemory: Record<string, number>;
  /** This level's copy of the deck by tile id, including boss changes like cursed tiles. */
  tiles: Record<number, Tile>;
  /** Tile ids still to draw, next first. */
  drawPile: number[];
  hand: number[];
  /** Played or discarded this level. */
  spent: number[];
  /** Face-down tiles not yet flipped, played or discarded. */
  hidden: number[];
  /** Flips left before the next play (The Shroud). Missing on levels saved before flipping existed. */
  peeksLeft?: number;
  /** Glass tiles that broke; the run removes them from the deck. */
  destroyed: number[];
  /** Coins relics earned during the level, paid with its reward. Missing on older saves. */
  coinsEarned?: number;
  selected: number[];
  targetScore: number;
  score: number;
  playsLeft: number;
  discardsLeft: number;
  discardsUsed: number;
  played: PlayedWord[];
  timeLimitSeconds: number | null;
  status: "playing" | "won" | "lost";
  /** Set when the level was lost because no word could be played and no discards were left. */
  stuck?: boolean;
  lastRejection: HandRejectReason | null;
}

export type HandLevelAction =
  | { type: "select"; tileId: number }
  | { type: "deselect-last" }
  /** Removes one tile from the selection, keeping the order of the rest. */
  | { type: "deselect"; tileId: number }
  | { type: "clear" }
  /** Turns a face-down tile in the hand face up for good. Costs one flip. */
  | { type: "peek"; tileId: number }
  | { type: "play" }
  | { type: "discard" }
  | { type: "timeout" };

export interface CreateHandLevel {
  deck: readonly Tile[];
  targetScore: number;
  relics: string[];
  boss: BossId | null;
  rng: Rng;
  config?: HandLevelConfig;
}

export function createHandLevel({ deck, targetScore, relics, boss, rng, config = DEFAULT_HAND_LEVEL }: CreateHandLevel): HandLevelState {
  let { handSize, plays, discards } = config;
  for (const id of relics) {
    const start = getRelic(id).onLevelStart?.();
    handSize += start?.handSize ?? 0;
    plays += start?.submissions ?? 0;
    discards += start?.discards ?? 0;
  }
  if (boss === "single-use") discards = 0;

  const tiles: Record<number, Tile> = {};
  for (const t of deck) tiles[t.id] = { ...t };
  const order = rng.shuffle(deck.map((t) => t.id));

  let hidden: number[] = [];
  if (boss === "face-down") hidden = rng.shuffle(order).slice(0, BOSS_PARAMS.faceDownTiles);
  if (boss === "cursed") {
    const plain = order.filter((id) => !tiles[id]!.mod);
    for (const id of rng.shuffle(plain).slice(0, BOSS_PARAMS.cursedTiles)) tiles[id] = { ...tiles[id]!, mod: "cursed" };
  }

  return {
    config: { ...config, handSize, plays, discards },
    boss,
    relics,
    relicMemory: {},
    tiles,
    hand: order.slice(0, handSize),
    drawPile: order.slice(handSize),
    spent: [],
    hidden,
    peeksLeft: boss === "face-down" ? BOSS_PARAMS.peeksPerPlay : 0,
    destroyed: [],
    coinsEarned: 0,
    selected: [],
    targetScore,
    score: 0,
    playsLeft: plays,
    discardsLeft: discards,
    discardsUsed: 0,
    played: [],
    timeLimitSeconds: boss === "time-limit" ? BOSS_PARAMS.timeLimitSeconds : null,
    status: "playing",
    lastRejection: null,
  };
}

/** The selected tiles spelled out. Every letter of a wild tile is a "?". */
export function spellTiles(tiles: Readonly<Record<number, Tile>>, ids: readonly number[]): string {
  return ids
    .map((id) => {
      const t = tiles[id]!;
      return t.mod === "wildcard" ? "?".repeat(t.text.length) : t.text;
    })
    .join("");
}

const wordsByLength = new WeakMap<Dictionary, Map<number, string[]>>();

/** Accepted words of length `n`, alphabetical. Built once per dictionary. */
function wordsOfLength(dict: Dictionary, n: number): readonly string[] {
  let byLength = wordsByLength.get(dict);
  if (!byLength) {
    byLength = new Map();
    for (const w of dict.accept) {
      const list = byLength.get(w.length);
      if (list) list.push(w);
      else byLength.set(w.length, [w]);
    }
    for (const list of byLength.values()) list.sort();
    wordsByLength.set(dict, byLength);
  }
  return byLength.get(n) ?? [];
}

/** Every accepted word matching `pattern`, where "?" matches any letter, alphabetical. */
export function* matchPattern(pattern: string, dict: Dictionary): Generator<string> {
  const wild = pattern.indexOf("?");
  if (wild < 0) {
    if (dict.accept.has(pattern)) yield pattern;
    return;
  }
  // Letters before the first "?" must start some word.
  const head = pattern.slice(0, wild);
  if (head && !dict.prefixes.has(head)) return;
  outer: for (const w of wordsOfLength(dict, pattern.length)) {
    for (let i = 0; i < pattern.length; i++) {
      const c = pattern[i]!;
      if (c !== "?" && c !== w[i]) continue outer;
    }
    yield w;
  }
}

/**
 * The word a selection plays as. Wild tiles become whatever word scores the
 * most (common words, then alphabetical order, break ties), or null when the
 * tiles spell no word.
 */
export function bestHandWord(state: HandLevelState, tileIds: readonly number[], dict: Dictionary) {
  let best: { word: string; score: ScoreBreakdown; memory: Record<string, number> } | null = null;
  let bestCommon = false;
  for (const word of matchPattern(spellTiles(state.tiles, tileIds), dict)) {
    const { score, memory } = scoreHandWord(state, tileIds, word);
    const common = dict.common.has(word);
    if (!best || score.total > best.score.total || (score.total === best.score.total && common && !bestCommon)) {
      best = { word, score, memory };
      bestCommon = common;
    }
  }
  return best;
}

/** points (letter values, gold doubled) + tile bonuses, times mult by tile count, then relics. */
export function scoreHandWord(state: HandLevelState, tileIds: readonly number[], word: string) {
  const steps: ScoreStep[] = [];
  let base = 0;
  let bonus = 0;
  for (const id of tileIds) base += tilePoints(state.tiles[id]!);
  steps.push({ source: "tiles", kind: "base", value: base });

  const goldCounts = !state.relics.some((r) => getRelic(r).disablesGoldPoints);
  for (const id of tileIds) {
    const tile = state.tiles[id]!;
    if (tile.mod === "gold" && goldCounts) {
      const extra = tilePoints(tile);
      bonus += extra;
      steps.push({ source: "gold", kind: "bonus", value: extra });
    }
    if (tile.mod === "glass") {
      bonus += GLASS_BONUS;
      steps.push({ source: "glass", kind: "bonus", value: GLASS_BONUS });
    }
    if (tile.mod === "cursed") {
      bonus -= BOSS_PARAMS.cursedPenalty;
      steps.push({ source: "cursed", kind: "bonus", value: -BOSS_PARAMS.cursedPenalty });
    }
  }

  const mult = state.config.tileMult[tileIds.length] ?? 1;
  steps.push({ source: "tiles", kind: "mult", value: mult });

  return finishScore(
    { base, bonus, mult, steps },
    state.relics,
    state.relicMemory,
    {
      mode: "deck",
      word,
      tileIds,
      tiles: state.tiles,
      isTarget: false,
      targetsTouched: 0,
      wordsScored: state.played.length,
      playsLeft: state.playsLeft,
      discardsUsed: state.discardsUsed,
    },
    state.boss,
  );
}

/**
 * Moves `ids` out of the hand. New tiles take the vacated places so the hand
 * keeps its layout; if the draw pile runs dry the gaps close up.
 */
function spend(state: HandLevelState, ids: readonly number[]) {
  const drawPile = state.drawPile.slice();
  const hand: number[] = [];
  for (const id of state.hand) {
    if (!ids.includes(id)) hand.push(id);
    else if (drawPile.length > 0) hand.push(drawPile.shift()!);
  }
  // Hand size can be above the current hand (e.g. a wider hand); top up at the end.
  while (hand.length < state.config.handSize && drawPile.length > 0) hand.push(drawPile.shift()!);
  return {
    hand,
    drawPile,
    spent: [...state.spent, ...ids],
    hidden: state.hidden.filter((id) => !ids.includes(id)),
    selected: [],
  };
}

const maxSelect = (config: HandLevelConfig) => Math.max(config.tileMult.length - 1, config.discardSize);

/**
 * True when some ordered selection of tiles from the hand spells an accepted
 * word the boss rules allow. Face-down tiles count (a player can play them
 * blind), and wild tiles match any letters.
 */
export function hasPlayableWord(state: HandLevelState, dict: Dictionary): boolean {
  const maxTiles = state.config.tileMult.length - 1;
  const minTiles = state.boss === "no-singles" ? 2 : 1;
  const picked: number[] = [];

  const walk = (): boolean => {
    if (picked.length >= minTiles && !matchPattern(spellTiles(state.tiles, picked), dict).next().done) return true;
    if (picked.length === maxTiles) return false;
    for (const id of state.hand) {
      if (picked.includes(id)) continue;
      picked.push(id);
      const found = walk();
      picked.pop();
      if (found) return true;
    }
    return false;
  };
  return walk();
}

/**
 * A level with no discards left and no word in hand can never progress, and
 * the player has no way to lose it, so it ends as lost. `canRescue` is true
 * while the player holds a consumable that could still change the hand.
 */
export function settleHandLevel(state: HandLevelState, dict: Dictionary, canRescue = false): HandLevelState {
  if (state.status !== "playing" || canRescue || state.discardsLeft > 0 || hasPlayableWord(state, dict)) return state;
  return { ...state, selected: [], status: "lost", stuck: true };
}

export function handLevelReducer(state: HandLevelState, action: HandLevelAction, dict: Dictionary): HandLevelState {
  if (state.status !== "playing") {
    return action.type === "play" || action.type === "discard" ? { ...state, lastRejection: "level-over" } : state;
  }
  switch (action.type) {
    case "select": {
      const { tileId } = action;
      if (!state.hand.includes(tileId) || state.selected.includes(tileId)) return state;
      if (state.selected.length >= maxSelect(state.config)) return state;
      return { ...state, selected: [...state.selected, tileId], lastRejection: null };
    }
    case "deselect-last":
      return { ...state, selected: state.selected.slice(0, -1), lastRejection: null };
    case "deselect":
      return { ...state, selected: state.selected.filter((id) => id !== action.tileId), lastRejection: null };
    case "clear":
      return { ...state, selected: [], lastRejection: null };
    case "peek": {
      if (!state.hidden.includes(action.tileId) || !state.hand.includes(action.tileId)) return state;
      const left = state.peeksLeft ?? BOSS_PARAMS.peeksPerPlay;
      if (left <= 0) return { ...state, lastRejection: "no-peeks" };
      return { ...state, hidden: state.hidden.filter((id) => id !== action.tileId), peeksLeft: left - 1, lastRejection: null };
    }
    case "timeout":
      return state.timeLimitSeconds === null ? state : { ...state, selected: [], status: "lost" };

    case "discard": {
      // Rejected actions keep the selection and cost nothing.
      if (state.selected.length === 0) return { ...state, lastRejection: "empty" };
      if (state.discardsLeft === 0) return { ...state, lastRejection: "no-discards" };
      if (state.selected.length > state.config.discardSize) return { ...state, lastRejection: "too-many" };
      const next = { ...state, ...spend(state, state.selected) };
      return {
        ...next,
        discardsLeft: state.discardsLeft - 1,
        discardsUsed: state.discardsUsed + 1,
        status: next.hand.length === 0 ? "lost" : "playing",
        lastRejection: null,
      };
    }

    case "play": {
      const sel = state.selected;
      if (sel.length === 0) return { ...state, lastRejection: "empty" };
      if (sel.length > state.config.tileMult.length - 1) return { ...state, lastRejection: "too-many" };
      if (state.boss === "no-singles" && sel.length === 1) return { ...state, lastRejection: "boss-rule" };
      const best = bestHandWord(state, sel, dict);
      if (!best) return { ...state, lastRejection: "not-a-word" };

      const { word, score, memory } = best;
      const total = state.score + score.total;
      const playsLeft = state.playsLeft - 1;
      // Each glass tile breaks half the time. The roll comes from the level's own state, so a replay breaks the same tiles.
      const glass = sel.filter(
        (id) =>
          state.tiles[id]!.mod === "glass" &&
          createRng("glass", id, state.targetScore, state.played.length, state.spent.length, state.score).next() < GLASS_BREAK_CHANCE,
      );
      const next = { ...state, ...spend(state, sel) };
      const coins = state.relics.reduce(
        (sum, r) => sum + (getRelic(r).onWordPlayed?.({ tileIds: sel, tiles: state.tiles, broken: glass }).coins ?? 0),
        0,
      );
      return {
        ...next,
        coinsEarned: (state.coinsEarned ?? 0) + coins,
        score: total,
        playsLeft,
        played: [...state.played, { word, tileIds: sel, score }],
        relicMemory: memory,
        peeksLeft: state.boss === "face-down" ? BOSS_PARAMS.peeksPerPlay : 0,
        destroyed: [...state.destroyed, ...glass],
        status: total >= state.targetScore ? "won" : playsLeft === 0 || next.hand.length === 0 ? "lost" : "playing",
        lastRejection: null,
      };
    }
  }
}
