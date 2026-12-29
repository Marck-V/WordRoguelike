import type { DeckRunAction, DeckRunState } from "@wr/engine";

/**
 * True for a deck run. The game used to have a second, board-based mode; a
 * saved run from it is anything without `mode: "deck"`, and is dropped on load.
 */
export const isDeckRun = (run: unknown): run is DeckRunState =>
  typeof run === "object" && run !== null && (run as { mode?: unknown }).mode === "deck";

/** The run in progress, saved after every action. */
export interface ActiveRunRecord {
  run: DeckRunState;
  startedAt: number;
  /** Time already spent on the current level, so a timed boss resumes where it left off. */
  levelElapsedMs: number;
  dictVersion: string;
}

/** One finished (or abandoned) run, for history and stats. */
export interface RunRecord {
  seed: string;
  /** "board" on records from the old board mode; missing on records from before deck mode, which were board runs too. */
  mode?: "board" | "deck";
  starterDeck?: string;
  won: boolean;
  abandoned: boolean;
  totalScore: number;
  roundReached: number;
  levelsCleared: number;
  wordsFound: number;
  relics: string[];
  bestWord: { word: string; score: number } | null;
  startedAt: number;
  endedAt: number;
  dictVersion: string;
}

export interface Stats {
  totalRuns: number;
  wins: number;
  bestScore: number;
  bestRound: number;
  totalWordsFound: number;
  totalLevelsCleared: number;
  bestWord: { word: string; score: number } | null;
  /** Relic id -> number of runs it was held at the end. */
  relicPicks: Record<string, number>;
}

export const EMPTY_STATS: Stats = {
  totalRuns: 0,
  wins: 0,
  bestScore: 0,
  bestRound: 0,
  totalWordsFound: 0,
  totalLevelsCleared: 0,
  bestWord: null,
  relicPicks: {},
};

export interface Settings {
  theme?: "system" | "light" | "dark";
  compactRelics?: boolean;
  refined?: boolean;
  grain?: number;
  /** Off removes the countdown on time-limit bosses (accessibility). */
  bossTimeLimits: boolean;
  sound: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  bossTimeLimits: true,
  sound: true,
};

export interface Unlock {
  relicId: string;
  unlockedAt: number;
}

/** Everything stored locally; also the shape of an exported save file's data. */
export interface SaveData {
  activeRun: ActiveRunRecord | null;
  history: RunRecord[];
  stats: Stats;
  settings: Settings;
  unlocks: Unlock[];
}

export const EMPTY_SAVE: SaveData = {
  activeRun: null,
  history: [],
  stats: EMPTY_STATS,
  settings: DEFAULT_SETTINGS,
  unlocks: [],
};

/** This browser's anonymous leaderboard identity. The token is a secret: it is the only proof of who posted a score. */
export interface PlayerIdentity {
  id: string;
  token: string;
  name: string;
}

/** What the server recorded for a finished daily run. */
export interface DailySubmission {
  levelsCleared: number;
  totalScore: number;
  won: boolean;
  /** False when the run was played under different rules than the day started on. */
  ranked: boolean;
  rank: number | null;
  rankedCount: number;
}

/** Today's (or the last) daily run played in this browser, kept apart from the regular run. */
export interface DailyRecord {
  date: string;
  seed: string;
  run: DeckRunState;
  /** Every action that changed the run, in order; the server replays these to score it. */
  actions: DeckRunAction[];
  startedAt: number;
  /** Null until the server accepts the finished run. */
  submitted: DailySubmission | null;
}
