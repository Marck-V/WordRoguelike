// Relics are passive effects defined as data plus optional hooks. Adding a
// relic means adding an entry here; the engine only calls the hooks.
import type { Tile } from "./types";

export type Rarity = "common" | "uncommon" | "rare";

export interface WordContext {
  word: string;
  tileIds: readonly number[];
  /** Looked up by tile id. */
  tiles: Readonly<Record<number, Tile>>;
  /** Words already scored this level, before this one. */
  wordsScored: number;
  /** Plays left, counting this one. */
  playsLeft: number;
  /** Discards used so far this level. */
  discardsUsed: number;
  /** This relic's per-level memory (starts at 0). */
  memory: number;
}

/**
 * What a relic adds to one word. Applied in a fixed order across all relics:
 * baseTimes, then bonus, then mult, then multTimes.
 */
export interface WordEffect {
  baseTimes?: number;
  bonus?: number;
  mult?: number;
  multTimes?: number;
  /** New value for this relic's memory. */
  memory?: number;
}

export interface LevelContext {
  playsLeft: number;
  /** Tiles in the deck. */
  deckSize?: number;
}

/** A word that was just played, after scoring. */
export interface PlayContext {
  tileIds: readonly number[];
  tiles: Readonly<Record<number, Tile>>;
  /** Glass tiles in the word that broke. */
  broken: readonly number[];
}

export interface RelicDef {
  id: string;
  name: string;
  description: string;
  rarity: Rarity;
  price: number;
  onLevelStart?(): { plays?: number; discards?: number; handSize?: number };
  onWordScored?(ctx: WordContext): WordEffect | null;
  /** Coins can be negative (a running cost). The level's total reward never drops below 0. */
  onLevelEnd?(ctx: LevelContext): { coins?: number };

  // Economy hooks.
  /** Coins earned during a level, paid with the level's reward. */
  onWordPlayed?(ctx: PlayContext): { coins?: number };
  /** Runs on arrival at the shop, after the level's reward is paid. */
  onShopEnter?(ctx: { currency: number }): { coins?: number };
  /** Runs when a tile is cut from the deck in the shop. `upgradePrice` is what its upgrade added to its price. */
  onTileRemoved?(ctx: { tile: Tile; upgradePrice: number }): { coins?: number };
  /** Coins paid out the moment the relic is bought. */
  onBuy?(): { coins?: number };
  /** Overrides the usual sell price (half the price). Negative means selling costs coins. */
  sellPrice?: number;
  /** Gold tiles no longer count double while this relic is held. */
  disablesGoldPoints?: boolean;
}

const VOWELS = new Set(["a", "e", "i", "o", "u"]);

/** Deck tiles above this count earn the Landlord rent. */
export const LANDLORD_BASE_DECK = 40;

export const RELICS: readonly RelicDef[] = [
  {
    id: "gerund",
    name: "Gerund",
    description: "Words ending in -ing get ×1.5 mult.",
    rarity: "common",
    price: 5,
    onWordScored: ({ word }) => (word.endsWith("ing") ? { multTimes: 1.5 } : null),
  },
  {
    id: "open-vowel",
    name: "Open Vowel",
    description: "Words starting with a vowel score triple base points.",
    rarity: "uncommon",
    price: 7,
    onWordScored: ({ word }) => (VOWELS.has(word[0]!) ? { baseTimes: 3 } : null),
  },
  {
    id: "rule-of-three",
    name: "Rule of Three",
    description: "Every third 3-tile word gives +1 mult for the rest of the level.",
    rarity: "uncommon",
    price: 6,
    onWordScored: ({ tileIds, memory }) => {
      const count = tileIds.length === 3 ? memory + 1 : memory;
      const mult = Math.floor(count / 3);
      return { memory: count, ...(mult > 0 ? { mult } : {}) };
    },
  },
  {
    id: "short-stack",
    name: "Short Stack",
    description: "1- and 2-tile words get +4 bonus points.",
    rarity: "common",
    price: 4,
    onWordScored: ({ tileIds }) => (tileIds.length <= 2 ? { bonus: 4 } : null),
  },
  {
    id: "long-game",
    name: "Long Game",
    description: "4-tile words get +2 mult.",
    rarity: "uncommon",
    price: 6,
    onWordScored: ({ tileIds }) => (tileIds.length === 4 ? { mult: 2 } : null),
  },
  {
    id: "doubles",
    name: "Doubles",
    description: "Words with a double letter get +3 bonus points.",
    rarity: "common",
    price: 4,
    onWordScored: ({ word }) => (/(.)\1/.test(word) ? { bonus: 3 } : null),
  },
  {
    id: "opening-act",
    name: "Opening Act",
    description: "The first word each level gets ×2 mult.",
    rarity: "uncommon",
    price: 6,
    onWordScored: ({ wordsScored }) => (wordsScored === 0 ? { multTimes: 2 } : null),
  },
  {
    id: "goldsmith",
    name: "Goldsmith",
    description: "Each gold tile in a word gives +1 mult.",
    rarity: "uncommon",
    price: 6,
    onWordScored: ({ tileIds, tiles }) => {
      const gold = tileIds.filter((id) => tiles[id]!.mod === "gold").length;
      return gold > 0 ? { mult: gold } : null;
    },
  },
  {
    id: "deep-pockets",
    name: "Deep Pockets",
    description: "+1 submission every level.",
    rarity: "rare",
    price: 9,
    onLevelStart: () => ({ plays: 1 }),
  },
  {
    id: "thrift",
    name: "Thrift",
    description: "+1 coin per unused submission when a level ends.",
    rarity: "common",
    price: 4,
    onLevelEnd: ({ playsLeft }) => ({ coins: playsLeft }),
  },
  {
    id: "hoarder",
    name: "Hoarder",
    description: "+1 hand size.",
    rarity: "rare",
    price: 8,
    onLevelStart: () => ({ handSize: 1 }),
  },
  {
    id: "recycler",
    name: "Recycler",
    description: "+1 discard every level.",
    rarity: "uncommon",
    price: 6,
    onLevelStart: () => ({ discards: 1 }),
  },
  {
    id: "last-word",
    name: "Last Word",
    description: "The final play of a level gets ×2 mult.",
    rarity: "uncommon",
    price: 6,
    onWordScored: ({ playsLeft }) => (playsLeft === 1 ? { multTimes: 2 } : null),
  },
  {
    id: "steady-hand",
    name: "Steady Hand",
    description: "+3 mult while you haven't discarded this level.",
    rarity: "common",
    price: 5,
    onWordScored: ({ discardsUsed }) => (discardsUsed === 0 ? { mult: 3 } : null),
  },
  {
    id: "scrabbler",
    name: "Scrabbler",
    description: "Each tile with a letter worth 4+ points gives +6 bonus.",
    rarity: "common",
    price: 4,
    onWordScored: ({ tileIds, tiles }) => {
      const heavy = tileIds.filter((id) => /[fhvwykjxqz]/.test(tiles[id]!.text)).length;
      return heavy > 0 ? { bonus: heavy * 6 } : null;
    },
  },
  // ---------- coins ----------
  {
    id: "piggy-bank",
    name: "Piggy Bank",
    description: "On reaching the shop, +1 coin for every 5 coins you hold (up to +5).",
    rarity: "common",
    price: 4,
    onShopEnter: ({ currency }) => ({ coins: Math.min(5, Math.floor(currency / 5)) }),
  },
  {
    id: "landlord",
    name: "Landlord",
    description: `+1 coin at the end of each level for every 4 tiles your deck has above ${LANDLORD_BASE_DECK}.`,
    rarity: "uncommon",
    price: 5,
    onLevelEnd: ({ deckSize = 0 }) => ({ coins: Math.floor(Math.max(0, deckSize - LANDLORD_BASE_DECK) / 4) }),
  },
  {
    id: "scrap-dealer",
    name: "Scrap Dealer",
    description: "Cutting an upgraded tile refunds what its upgrade cost (gold 2, glass 1, wild 4).",
    rarity: "common",
    price: 3,
    onTileRemoved: ({ upgradePrice }) => ({ coins: upgradePrice }),
  },
  {
    id: "insurance-policy",
    name: "Insurance Policy",
    description: "+3 coins each time a glass tile breaks.",
    rarity: "common",
    price: 3,
    onWordPlayed: ({ broken }) => ({ coins: broken.length * 3 }),
  },
  {
    id: "gold-standard",
    name: "Gold Standard",
    description: "Each gold tile in a played word earns +1 coin, but gold tiles no longer count double.",
    rarity: "uncommon",
    price: 5,
    disablesGoldPoints: true,
    onWordPlayed: ({ tileIds, tiles }) => ({ coins: tileIds.filter((id) => tiles[id]!.mod === "gold").length }),
  },
  {
    id: "loan-shark",
    name: "Loan Shark",
    description: "Pays 12 coins when bought. Every level after pays 3 coins less. Getting rid of it costs 6 coins.",
    rarity: "rare",
    price: 2,
    onBuy: () => ({ coins: 12 }),
    onLevelEnd: () => ({ coins: -3 }),
    sellPrice: -6,
  },
];

const BY_ID = new Map(RELICS.map((r) => [r.id, r]));

export function getRelic(id: string): RelicDef {
  const relic = BY_ID.get(id);
  if (!relic) throw new Error(`unknown relic: ${id}`);
  return relic;
}

/** Relics from the removed board mode, which old run history and stats can still mention. */
const RETIRED_RELIC_NAMES: Readonly<Record<string, string>> = {
  "treasure-hunter": "Treasure Hunter",
  crossroads: "Crossroads",
};

/** A relic's name for display. Unlike getRelic, never throws: saved history can name relics the game no longer has. */
export function relicName(id: string): string {
  return BY_ID.get(id)?.name ?? RETIRED_RELIC_NAMES[id] ?? id;
}
