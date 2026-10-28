/** A target word and its precomputed candidate splits, best first. */
export interface TargetEntry {
  word: string;
  splits: string[][];
}

/** "cursed" only appears on boss boards. */
export type TileMod = "gold" | "glass" | "wildcard" | "cursed";

export interface Tile {
  id: number;
  text: string;
  mod?: TileMod;
  /** For wildcard tiles: the letter position that matches any letter. */
  wildIndex?: number;
}

export interface BoardWord {
  word: string;
  /** Every ordered tile-id sequence that spells this word. */
  paths: number[][];
  common: boolean;
  isTarget: boolean;
}

export interface BoardTarget {
  word: string;
  /** The exact tiles, in order, that count as finding this target. */
  tileIds: number[];
}

export interface BoardStats {
  extraWords: number;
  weightedExtraWords: number;
  crossWords: number;
  deadTiles: number;
  duplicateFragments: number;
  maxHubShare: number;
}

export interface Board {
  tiles: Tile[];
  targets: BoardTarget[];
  /** Sorted alphabetically. */
  words: BoardWord[];
  stats: BoardStats;
  /** False only if no attempt satisfied the hard constraints. */
  valid: boolean;
  /** Target picks tried before settling (1 = first pick worked). */
  attempts: number;
  dictVersion: string;
}
