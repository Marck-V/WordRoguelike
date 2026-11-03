// A deck-mode level: draw a hand of fragment tiles, then play words from it
// or discard to draw new tiles, and reach the target before plays run out.
// Played and discarded tiles leave the hand for the rest of the level.
import type { Dictionary } from "../dictionary";
import type { Tile } from "../board/types";
import { BOSS_PARAMS, type BossId } from "../bosses";
import { GLASS_BONUS } from "../items";
import { resolveWord } from "../level";
import { getRelic } from "../relics";
import type { Rng } from "../rng";
import { finishScore, type ScoreBreakdown, type ScoreStep } from "../scoring";
import { tileChips } from "./deck";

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

export type HandRejectReason = "empty" | "not-a-word" | "boss-rule" | "no-discards" | "too-many" | "level-over";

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
  /** Face-down tiles not yet played or discarded. */
  hidden: number[];
  /** Glass tiles that broke; the run removes them from the deck. */
  destroyed: number[];
  selected: number[];
  targetScore: number;
  score: number;
  playsLeft: number;
  discardsLeft: number;
  discardsUsed: number;
  played: PlayedWord[];
  timeLimitSeconds: number | null;
  status: "playing" | "won" | "lost";
  lastRejection: HandRejectReason | null;
}

export type HandLevelAction =
  | { type: "select"; tileId: number }
  | { type: "deselect-last" }
  /** Removes one tile from the selection, keeping the order of the rest. */
  | { type: "deselect"; tileId: number }
  | { type: "clear" }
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
    destroyed: [],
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

/** The selected tiles spelled out, with "?" at wildcard positions. */
export function spellTiles(tiles: Readonly<Record<number, Tile>>, ids: readonly number[]): string {
  return ids
    .map((id) => {
      const t = tiles[id]!;
      if (t.mod !== "wildcard" || t.wildIndex === undefined) return t.text;
      return t.text.slice(0, t.wildIndex) + "?" + t.text.slice(t.wildIndex + 1);
    })
    .join("");
}

/** chips (letter values, gold doubled) + tile bonuses, times mult by tile count, then relics. */
export function scoreHandWord(state: HandLevelState, tileIds: readonly number[], word: string) {
  const steps: ScoreStep[] = [];
  let base = 0;
  let bonus = 0;
  for (const id of tileIds) base += tileChips(state.tiles[id]!);
  steps.push({ source: "tiles", kind: "base", value: base });

  for (const id of tileIds) {
    const tile = state.tiles[id]!;
    if (tile.mod === "gold") {
      const extra = tileChips(tile);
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

/** Moves `ids` out of the hand and draws back up to hand size. */
function spend(state: HandLevelState, ids: readonly number[]) {
  const hand = state.hand.filter((id) => !ids.includes(id));
  const drawPile = state.drawPile.slice();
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
      const word = resolveWord(spellTiles(state.tiles, sel), dict);
      if (!word) return { ...state, lastRejection: "not-a-word" };

      const { score, memory } = scoreHandWord(state, sel, word);
      const total = state.score + score.total;
      const playsLeft = state.playsLeft - 1;
      const glass = sel.filter((id) => state.tiles[id]!.mod === "glass");
      const next = { ...state, ...spend(state, sel) };
      return {
        ...next,
        score: total,
        playsLeft,
        played: [...state.played, { word, tileIds: sel, score }],
        relicMemory: memory,
        destroyed: [...state.destroyed, ...glass],
        status: total >= state.targetScore ? "won" : playsLeft === 0 || next.hand.length === 0 ? "lost" : "playing",
        lastRejection: null,
      };
    }
  }
}
