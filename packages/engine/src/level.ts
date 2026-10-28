// A single level: pick tiles, submit words, reach the target before
// submissions run out. Pure reducer so the same rules run in the browser,
// in saves, and on a server replaying an action log.
import type { Dictionary } from "./dictionary";
import type { Board } from "./board/types";
import { BOSS_PARAMS, setupBoss, type BossId } from "./bosses";
import { GLASS_BONUS } from "./items";
import { getRelic, type WordContext } from "./relics";

export interface ScoringConfig {
  /** Base points indexed by tile count (index 0 unused). */
  basePoints: number[];
  /** Bonus points for spelling a hidden target with its own tiles. */
  targetBonus: number;
}

export const DEFAULT_SCORING: ScoringConfig = {
  basePoints: [0, 1, 2, 4, 8],
  targetBonus: 8,
};

export interface LevelConfig {
  submissions: number;
  /** Target as a share of the best possible score using every submission. */
  targetShare: number;
  scoring: ScoringConfig;
}

export const DEFAULT_LEVEL_CONFIG: LevelConfig = {
  submissions: 8,
  targetShare: 0.5,
  scoring: DEFAULT_SCORING,
};

export type ScoreStepKind = "base" | "baseTimes" | "bonus" | "mult" | "multTimes" | "multCap";

/** One line of a score breakdown. `source` is "tiles", "gold", "glass", "cursed", "hidden", "boss" or a relic id. */
export interface ScoreStep {
  source: string;
  kind: ScoreStepKind;
  value: number;
}

export interface ScoreBreakdown {
  base: number;
  bonus: number;
  multiplier: number;
  total: number;
  steps: ScoreStep[];
}

export interface FoundWord {
  word: string;
  tileIds: number[];
  isTarget: boolean;
  score: ScoreBreakdown;
}

export type LevelStatus = "playing" | "won" | "lost";

export type RejectReason = "empty" | "not-a-word" | "already-found" | "level-over" | "boss-rule";

export interface LevelState {
  board: Board;
  config: LevelConfig;
  /** The boss rule for this level, if it is a boss level. */
  boss: BossId | null;
  /** Face-down tiles that haven't been used yet. */
  hidden: number[];
  /** Set for timed levels; the UI sends "timeout" when it runs out. */
  timeLimitSeconds: number | null;
  /** Relic ids in slot order, fixed for the level. */
  relics: string[];
  relicMemory: Record<string, number>;
  targetScore: number;
  score: number;
  submissionsLeft: number;
  found: FoundWord[];
  selected: number[];
  /** Glass tiles that have been used up. */
  broken: number[];
  /** Tiles highlighted by the Reveal consumable. */
  revealed: number[];
  /** Board rerolls used this level. */
  rerolls: number;
  status: LevelStatus;
  /** Why the most recent submit was rejected, if it was. */
  lastRejection: RejectReason | null;
}

export type LevelAction =
  | { type: "select"; tileId: number }
  | { type: "deselect-last" }
  | { type: "clear" }
  | { type: "submit" }
  | { type: "timeout" };

const sameTiles = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((t, i) => t === b[i]);

const isTargetPath = (board: Board, tileIds: readonly number[]) =>
  board.targets.some((t) => sameTiles(t.tileIds, tileIds));

/** Score without relics or tile mods; used to set level targets. */
export function baseWordScore(board: Board, tileIds: readonly number[], scoring: ScoringConfig): number {
  return (scoring.basePoints[tileIds.length] ?? 0) + (isTargetPath(board, tileIds) ? scoring.targetBonus : 0);
}

/** Best plain total from `submissions` distinct words, using each word's best tile path. */
export function bestPossibleScore(board: Board, submissions: number, scoring: ScoringConfig): number {
  const best = board.words
    .map((w) => Math.max(...w.paths.map((p) => baseWordScore(board, p, scoring))))
    .sort((a, b) => b - a);
  return best.slice(0, submissions).reduce((a, b) => a + b, 0);
}

/**
 * Full score for a word: tile count base, tile mods, hidden-word bonus, then
 * relic effects in phase order (baseTimes, bonus, mult, multTimes), each phase
 * in relic slot order.
 */
export function scoreWord(
  level: LevelState,
  tileIds: readonly number[],
  word: string,
): { score: ScoreBreakdown; memory: Record<string, number> } {
  const { board, config } = level;
  const tiles = board.tiles;
  const steps: ScoreStep[] = [];
  const isTarget = isTargetPath(board, tileIds);

  let base = config.scoring.basePoints[tileIds.length] ?? 0;
  steps.push({ source: "tiles", kind: "base", value: base });
  let bonus = 0;
  let mult = 1;

  for (const id of tileIds) {
    if (tiles[id]!.mod === "gold") {
      base *= 2;
      steps.push({ source: "gold", kind: "baseTimes", value: 2 });
    }
  }
  if (isTarget) {
    bonus += config.scoring.targetBonus;
    steps.push({ source: "hidden", kind: "bonus", value: config.scoring.targetBonus });
  }
  for (const id of tileIds) {
    if (tiles[id]!.mod === "glass") {
      bonus += GLASS_BONUS;
      steps.push({ source: "glass", kind: "bonus", value: GLASS_BONUS });
    }
    if (tiles[id]!.mod === "cursed") {
      bonus -= BOSS_PARAMS.cursedPenalty;
      steps.push({ source: "cursed", kind: "bonus", value: -BOSS_PARAMS.cursedPenalty });
    }
  }

  const targetOwners = new Set<number>();
  for (const id of tileIds) {
    const owner = board.targets.findIndex((t) => t.tileIds.includes(id));
    if (owner >= 0) targetOwners.add(owner);
  }

  const memory = { ...level.relicMemory };
  const effects = level.relics.flatMap((id) => {
    const hook = getRelic(id).onWordScored;
    if (!hook) return [];
    const ctx: WordContext = {
      word,
      tileIds,
      tiles,
      isTarget,
      targetsTouched: targetOwners.size,
      wordsScored: level.found.length,
      memory: memory[id] ?? 0,
    };
    const effect = hook(ctx);
    if (!effect) return [];
    if (effect.memory !== undefined) memory[id] = effect.memory;
    return [{ id, effect }];
  });

  for (const { id, effect } of effects) {
    if (effect.baseTimes) {
      base *= effect.baseTimes;
      steps.push({ source: id, kind: "baseTimes", value: effect.baseTimes });
    }
  }
  for (const { id, effect } of effects) {
    if (effect.bonus) {
      bonus += effect.bonus;
      steps.push({ source: id, kind: "bonus", value: effect.bonus });
    }
  }
  for (const { id, effect } of effects) {
    if (effect.mult) {
      mult += effect.mult;
      steps.push({ source: id, kind: "mult", value: effect.mult });
    }
  }
  for (const { id, effect } of effects) {
    if (effect.multTimes) {
      mult *= effect.multTimes;
      steps.push({ source: id, kind: "multTimes", value: effect.multTimes });
    }
  }
  if (level.boss === "mult-cap" && mult > BOSS_PARAMS.multCap) {
    mult = BOSS_PARAMS.multCap;
    steps.push({ source: "boss", kind: "multCap", value: BOSS_PARAMS.multCap });
  }

  return {
    score: { base, bonus, multiplier: mult, total: Math.round((base + bonus) * mult), steps },
    memory,
  };
}

export function createLevel(
  rawBoard: Board,
  config: LevelConfig = DEFAULT_LEVEL_CONFIG,
  relics: string[] = [],
  boss: BossId | null = null,
): LevelState {
  const { board, hidden } = setupBoss(rawBoard, boss);
  const best = bestPossibleScore(board, config.submissions, config.scoring);
  const extraSubmissions = relics.reduce((n, id) => n + (getRelic(id).onLevelStart?.().submissions ?? 0), 0);
  return {
    board,
    config,
    boss,
    hidden,
    timeLimitSeconds: boss === "time-limit" ? BOSS_PARAMS.timeLimitSeconds : null,
    relics,
    relicMemory: {},
    targetScore: Math.max(1, Math.round(best * config.targetShare)),
    score: 0,
    submissionsLeft: config.submissions + extraSubmissions,
    found: [],
    selected: [],
    broken: [],
    revealed: [],
    rerolls: 0,
    status: "playing",
    lastRejection: null,
  };
}

/** The selected tiles spelled out, with "?" at wildcard positions. */
export function spellPattern(board: Board, tileIds: readonly number[]): string {
  return tileIds
    .map((id) => {
      const tile = board.tiles[id]!;
      if (tile.mod !== "wildcard" || tile.wildIndex === undefined) return tile.text;
      return tile.text.slice(0, tile.wildIndex) + "?" + tile.text.slice(tile.wildIndex + 1);
    })
    .join("");
}

/** First accepted word matching the pattern, trying "?" as a..z in order. */
export function resolveWord(pattern: string, dict: Dictionary, skip: ReadonlySet<string> = new Set()): string | null {
  const wild = pattern.indexOf("?");
  if (wild < 0) return dict.accept.has(pattern) && !skip.has(pattern) ? pattern : null;
  for (let c = 97; c <= 122; c++) {
    const found = resolveWord(pattern.slice(0, wild) + String.fromCharCode(c) + pattern.slice(wild + 1), dict, skip);
    if (found) return found;
  }
  return null;
}

export function levelReducer(state: LevelState, action: LevelAction, dict: Dictionary): LevelState {
  if (state.status !== "playing") {
    return action.type === "submit" ? { ...state, lastRejection: "level-over" } : state;
  }
  const maxTiles = state.config.scoring.basePoints.length - 1;

  switch (action.type) {
    case "select": {
      const { tileId } = action;
      if (
        !state.board.tiles[tileId] ||
        state.broken.includes(tileId) ||
        state.selected.includes(tileId) ||
        state.selected.length >= maxTiles
      ) {
        return state;
      }
      return { ...state, selected: [...state.selected, tileId], lastRejection: null };
    }
    case "deselect-last":
      return { ...state, selected: state.selected.slice(0, -1), lastRejection: null };
    case "clear":
      return { ...state, selected: [], lastRejection: null };
    case "timeout":
      return state.timeLimitSeconds === null ? state : { ...state, selected: [], status: "lost" };
    case "submit": {
      // Rejected submissions keep the selection and cost nothing.
      if (state.selected.length === 0) return { ...state, lastRejection: "empty" };
      if (state.boss === "no-singles" && state.selected.length === 1) return { ...state, lastRejection: "boss-rule" };
      const pattern = spellPattern(state.board, state.selected);
      const foundWords = new Set(state.found.map((f) => f.word));
      // A wildcard skips words already found, so it can still make a new one.
      const word = resolveWord(pattern, dict, foundWords);
      if (!word) {
        const repeat = resolveWord(pattern, dict) !== null;
        return { ...state, lastRejection: repeat ? "already-found" : "not-a-word" };
      }

      const { score, memory } = scoreWord(state, state.selected, word);
      const isTarget = isTargetPath(state.board, state.selected);
      const total = state.score + score.total;
      const submissionsLeft = state.submissionsLeft - 1;
      const status: LevelStatus =
        total >= state.targetScore ? "won" : submissionsLeft === 0 ? "lost" : "playing";
      // Glass breaks after one use; under the single-use boss, every tile does.
      const usedUp =
        state.boss === "single-use"
          ? state.selected
          : state.selected.filter((id) => state.board.tiles[id]!.mod === "glass");

      return {
        ...state,
        score: total,
        submissionsLeft,
        found: [...state.found, { word, tileIds: state.selected, isTarget, score }],
        selected: [],
        broken: [...state.broken, ...usedUp],
        hidden: state.hidden.filter((id) => !state.selected.includes(id)),
        relicMemory: memory,
        status,
        lastRejection: null,
      };
    }
  }
}
