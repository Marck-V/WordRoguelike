import type { DeckRunState, RunState } from "@wr/engine";

/** A board-mode or deck-mode run. Deck runs carry `mode: "deck"`. */
export type AnyRun = RunState | DeckRunState;

export const isDeckRun = (run: AnyRun): run is DeckRunState => "mode" in run && run.mode === "deck";

/** The run in progress, saved after every action. */
export interface ActiveRunRecord {
  run: AnyRun;
  startedAt: number;
  /** Time already spent on the current level, so a timed boss resumes where it left off. */
  levelElapsedMs: number;
  dictVersion: string;
}

/** One finished (or abandoned) run, for history and stats. */
export interface RunRecord {
  seed: string;
  /** Missing on records saved before deck mode existed, which were all board runs. */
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
