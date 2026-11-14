// Shared data types: tiles and the precomputed target words that starter
// decks and tile pools are cut from.

/** A target word and its precomputed candidate splits into fragments, best first. */
export interface TargetEntry {
  word: string;
  splits: string[][];
}

/** "cursed" is boss-only. */
export type TileMod = "gold" | "glass" | "wildcard" | "cursed";

export interface Tile {
  id: number;
  text: string;
  mod?: TileMod;
}
