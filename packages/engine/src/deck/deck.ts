// Decks of fragment tiles for deck mode, the starter decks ("word sets"),
// and how much each tile is worth.
import type { Tile } from "../board/types";
import type { TargetEntry } from "../board/types";
import type { Rng } from "../rng";

/** Scrabble letter values: tiles with rare letters are worth more but are harder to use. */
export const LETTER_VALUE: Readonly<Record<string, number>> = {
  a: 1, b: 3, c: 3, d: 2, e: 1, f: 4, g: 2, h: 4, i: 1, j: 8, k: 5, l: 1, m: 3,
  n: 1, o: 1, p: 3, q: 10, r: 1, s: 1, t: 1, u: 1, v: 4, w: 4, x: 8, y: 4, z: 10,
};

/** Points a tile adds to a word: the sum of its letter values. Wild letters are worth nothing. */
export const tilePoints = (tile: Tile) =>
  tile.mod === "wildcard" ? 0 : [...tile.text].reduce((s, c) => s + (LETTER_VALUE[c] ?? 0), 0);

export type StarterDeckId = "classic" | "gerund" | "latinate" | "prefixer" | "grab-bag";

export interface StarterDeck {
  id: StarterDeckId;
  name: string;
  description: string;
  /** Picks the words whose splits make up the deck; null samples common fragments instead. */
  filter: ((t: TargetEntry) => boolean) | null;
  perk: {
    relics?: string[];
    discards?: number;
    handSize?: number;
    coins?: number;
  };
}

export const STARTER_DECKS: readonly StarterDeck[] = [
  {
    id: "classic",
    name: "Classic",
    description: "Fragments from all kinds of words. No perk.",
    filter: () => true,
    perk: {},
  },
  {
    id: "gerund",
    name: "Gerund",
    description: "Built from -ing words. Starts with the Gerund relic.",
    filter: (t) => t.word.endsWith("ing"),
    perk: { relics: ["gerund"] },
  },
  {
    id: "latinate",
    name: "Latinate",
    description: "Built from -tion and -sion words. +1 discard every level.",
    filter: (t) => /(tion|sion)$/.test(t.word),
    perk: { discards: 1 },
  },
  {
    id: "prefixer",
    name: "Prefixer",
    description: "Built from words starting re-, con-, pre-, un-, dis- or in-. +1 hand size.",
    filter: (t) => /^(re|con|pre|un|dis|in)/.test(t.word),
    perk: { handSize: 1 },
  },
  {
    id: "grab-bag",
    name: "Grab Bag",
    description: "The most common fragments, in proportion. Lots of small words. Starts with 4 extra coins.",
    filter: null,
    perk: { coins: 4 },
  },
];

export function getStarterDeck(id: StarterDeckId): StarterDeck {
  const deck = STARTER_DECKS.find((d) => d.id === id);
  if (!deck) throw new Error(`unknown starter deck: ${id}`);
  return deck;
}

/** Words whose best split goes into a starter deck: 10 words, 40 tiles. */
export const STARTER_DECK_WORDS = 10;

/** How often each fragment appears across all targets' best splits, most common first. */
export function fragmentFrequency(targets: readonly TargetEntry[], limit = 300): [string, number][] {
  const freq = new Map<string, number>();
  for (const t of targets) for (const f of t.splits[0] ?? []) freq.set(f, (freq.get(f) ?? 0) + 1);
  return [...freq].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit);
}

export function weightedFragment(rng: Rng, entries: readonly [string, number][]): string {
  const total = entries.reduce((s, [, n]) => s + n, 0);
  let roll = rng.next() * total;
  for (const [f, n] of entries) if ((roll -= n) < 0) return f;
  return entries[0]![0];
}

/** Builds a starter deck's tiles, with ids 0..n-1. */
export function buildStarterDeck(id: StarterDeckId, targets: readonly TargetEntry[], rng: Rng): Tile[] {
  const starter = getStarterDeck(id);
  let texts: string[];
  if (starter.filter) {
    const pool = targets.filter(starter.filter);
    texts = rng.shuffle(pool).slice(0, STARTER_DECK_WORDS).flatMap((t) => t.splits[0]!);
  } else {
    const entries = fragmentFrequency(targets);
    texts = Array.from({ length: STARTER_DECK_WORDS * 4 }, () => weightedFragment(rng, entries));
  }
  return texts.map((text, id) => ({ id, text }));
}

/** Fragments by how often they begin or end a target's best split, most common first. */
export function edgeFragmentFrequency(
  targets: readonly TargetEntry[],
  edge: "start" | "end",
  limit = 60,
): [string, number][] {
  const freq = new Map<string, number>();
  for (const t of targets) {
    const split = t.splits[0];
    const fragment = edge === "start" ? split?.[0] : split?.[split.length - 1];
    if (fragment) freq.set(fragment, (freq.get(fragment) ?? 0) + 1);
  }
  return [...freq].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit);
}

/** Common fragments worth at least `min` points, for packs of high-scoring tiles. */
export function heavyFragments(targets: readonly TargetEntry[], min = 6, limit = 60): [string, number][] {
  return fragmentFrequency(targets, 1000)
    .filter(([text]) => tilePoints({ id: 0, text }) >= min)
    .slice(0, limit);
}
