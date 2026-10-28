// Relics are passive effects defined as data plus optional hooks. Adding a
// relic means adding an entry here; the engine only calls the hooks.
import type { Tile } from "./board/types";

export type Rarity = "common" | "uncommon" | "rare";

export interface WordContext {
  word: string;
  tileIds: readonly number[];
  tiles: readonly Tile[];
  isTarget: boolean;
  /** Distinct hidden targets whose tiles appear in this word. */
  targetsTouched: number;
  /** Words already scored this level, before this one. */
  wordsScored: number;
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
  submissionsLeft: number;
}

export interface RelicDef {
  id: string;
  name: string;
  description: string;
  rarity: Rarity;
  price: number;
  onLevelStart?(): { submissions?: number };
  onWordScored?(ctx: WordContext): WordEffect | null;
  onLevelEnd?(ctx: LevelContext): { coins?: number };
}

const VOWELS = new Set(["a", "e", "i", "o", "u"]);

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
    id: "treasure-hunter",
    name: "Treasure Hunter",
    description: "Hidden words get +1 mult.",
    rarity: "common",
    price: 5,
    onWordScored: ({ isTarget }) => (isTarget ? { mult: 1 } : null),
  },
  {
    id: "crossroads",
    name: "Crossroads",
    description: "Words using tiles from two or more hidden words get +2 mult.",
    rarity: "rare",
    price: 8,
    onWordScored: ({ targetsTouched }) => (targetsTouched >= 2 ? { mult: 2 } : null),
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
    onLevelStart: () => ({ submissions: 1 }),
  },
  {
    id: "thrift",
    name: "Thrift",
    description: "+1 coin per unused submission when a level ends.",
    rarity: "common",
    price: 4,
    onLevelEnd: ({ submissionsLeft }) => ({ coins: submissionsLeft }),
  },
];

const BY_ID = new Map(RELICS.map((r) => [r.id, r]));

export function getRelic(id: string): RelicDef {
  const relic = BY_ID.get(id);
  if (!relic) throw new Error(`unknown relic: ${id}`);
  return relic;
}
