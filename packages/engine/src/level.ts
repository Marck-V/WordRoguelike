// A single level: pick tiles, submit words, reach the target before
// submissions run out. Pure reducer so the same rules run in the browser,
// in saves, and on a server replaying an action log.
import type { Dictionary } from "./dictionary";
import type { Board } from "./board/types";

export interface ScoringConfig {
  /** Base points indexed by tile count (index 0 unused). */
  basePoints: number[];
  /** Bonus base points for spelling a hidden target with its own tiles. */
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

export interface ScoreBreakdown {
  base: number;
  bonus: number;
  multiplier: number;
  total: number;
}

export interface FoundWord {
  word: string;
  tileIds: number[];
  isTarget: boolean;
  score: ScoreBreakdown;
}

export type LevelStatus = "playing" | "won" | "lost";

export type RejectReason = "empty" | "not-a-word" | "already-found" | "level-over";

export interface LevelState {
  board: Board;
  config: LevelConfig;
  targetScore: number;
  score: number;
  submissionsLeft: number;
  found: FoundWord[];
  selected: number[];
  status: LevelStatus;
  /** Why the most recent submit was rejected, if it was. */
  lastRejection: RejectReason | null;
}

export type LevelAction =
  | { type: "select"; tileId: number }
  | { type: "deselect-last" }
  | { type: "clear" }
  | { type: "submit" };

const sameTiles = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((t, i) => t === b[i]);

export function scoreWord(board: Board, tileIds: readonly number[], scoring: ScoringConfig): ScoreBreakdown {
  const base = scoring.basePoints[tileIds.length] ?? 0;
  const isTarget = board.targets.some((t) => sameTiles(t.tileIds, tileIds));
  const bonus = isTarget ? scoring.targetBonus : 0;
  const multiplier = 1;
  return { base, bonus, multiplier, total: (base + bonus) * multiplier };
}

/** Best total from `submissions` distinct words, using each word's best tile path. */
export function bestPossibleScore(board: Board, submissions: number, scoring: ScoringConfig): number {
  const best = board.words
    .map((w) => Math.max(...w.paths.map((p) => scoreWord(board, p, scoring).total)))
    .sort((a, b) => b - a);
  return best.slice(0, submissions).reduce((a, b) => a + b, 0);
}

export function createLevel(board: Board, config: LevelConfig = DEFAULT_LEVEL_CONFIG): LevelState {
  const best = bestPossibleScore(board, config.submissions, config.scoring);
  return {
    board,
    config,
    targetScore: Math.max(1, Math.round(best * config.targetShare)),
    score: 0,
    submissionsLeft: config.submissions,
    found: [],
    selected: [],
    status: "playing",
    lastRejection: null,
  };
}

export const spell = (board: Board, tileIds: readonly number[]) =>
  tileIds.map((id) => board.tiles[id]!.text).join("");

export function levelReducer(state: LevelState, action: LevelAction, dict: Dictionary): LevelState {
  if (state.status !== "playing") {
    return action.type === "submit" ? { ...state, lastRejection: "level-over" } : state;
  }
  const maxTiles = state.config.scoring.basePoints.length - 1;

  switch (action.type) {
    case "select": {
      const { tileId } = action;
      if (!state.board.tiles[tileId] || state.selected.includes(tileId) || state.selected.length >= maxTiles) {
        return state;
      }
      return { ...state, selected: [...state.selected, tileId], lastRejection: null };
    }
    case "deselect-last":
      return { ...state, selected: state.selected.slice(0, -1), lastRejection: null };
    case "clear":
      return { ...state, selected: [], lastRejection: null };
    case "submit": {
      // Rejected submissions keep the selection and cost nothing.
      if (state.selected.length === 0) return { ...state, lastRejection: "empty" };
      const word = spell(state.board, state.selected);
      if (!dict.accept.has(word)) return { ...state, lastRejection: "not-a-word" };
      if (state.found.some((f) => f.word === word)) return { ...state, lastRejection: "already-found" };

      const score = scoreWord(state.board, state.selected, state.config.scoring);
      const isTarget = score.bonus > 0;
      const total = state.score + score.total;
      const submissionsLeft = state.submissionsLeft - 1;
      const status: LevelStatus =
        total >= state.targetScore ? "won" : submissionsLeft === 0 ? "lost" : "playing";

      return {
        ...state,
        score: total,
        submissionsLeft,
        found: [...state.found, { word, tileIds: state.selected, isTarget, score }],
        selected: [],
        status,
        lastRejection: null,
      };
    }
  }
}
