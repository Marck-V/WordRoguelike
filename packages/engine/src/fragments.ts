// How words are cut into fragment tiles, and how tiles combine into words.
// The word build (packages/words) uses the rules and splitter to cut target
// words; the simulations use enumerateWords on plain fragment hands.
import type { Dictionary } from "./dictionary";

export const FRAGMENT_RULES = {
  /** Fragments each target word is cut into. */
  fragmentsPerTarget: 4,
  minFragmentLength: 2,
  maxFragmentLength: 4,
  /** Most tiles that can go into one word. */
  maxTilesPerWord: 4,
} as const;

/** Tiles without a vowel ("th", "sk", "ll") read as noise rather than chunks. */
export const hasVowel = (fragment: string) => /[aeiouy]/.test(fragment);

/**
 * Every way to cut `word` into exactly `parts` pieces whose lengths are all
 * within [minLen, maxLen] and that pass `allow`. Results are in left-to-right
 * lexical order of cut positions, so output is deterministic.
 */
export function legalSplits(
  word: string,
  parts: number,
  minLen: number,
  maxLen: number,
  allow: (fragment: string) => boolean = hasVowel,
): string[][] {
  const out: string[][] = [];
  const current: string[] = [];

  const walk = (start: number, remaining: number) => {
    const left = word.length - start;
    if (remaining === 0) {
      if (left === 0) out.push(current.slice());
      return;
    }
    if (left < remaining * minLen || left > remaining * maxLen) return;
    for (let len = minLen; len <= maxLen && len <= left; len++) {
      const fragment = word.slice(start, start + len);
      if (!allow(fragment)) continue;
      current.push(fragment);
      walk(start + len, remaining - 1);
      current.pop();
    }
  };

  walk(0, parts);
  return out;
}

/** word -> every ordered tile-index sequence that spells it. */
export type WordPaths = Map<string, number[][]>;

/**
 * Finds every accepted word formable from 1..maxTiles distinct tiles in order.
 * Depth-first, abandoning a branch as soon as the spelled string is not a
 * prefix of any accepted word.
 */
export function enumerateWords(fragments: readonly string[], dict: Dictionary, maxTiles: number): WordPaths {
  const found: WordPaths = new Map();
  const used = new Array<boolean>(fragments.length).fill(false);
  const path: number[] = [];

  const walk = (spelled: string) => {
    if (dict.accept.has(spelled)) {
      const paths = found.get(spelled);
      if (paths) paths.push(path.slice());
      else found.set(spelled, [path.slice()]);
    }
    if (path.length === maxTiles || !dict.prefixes.has(spelled)) return;
    for (let i = 0; i < fragments.length; i++) {
      if (used[i]) continue;
      used[i] = true;
      path.push(i);
      walk(spelled + fragments[i]);
      path.pop();
      used[i] = false;
    }
  };

  for (let i = 0; i < fragments.length; i++) {
    used[i] = true;
    path.push(i);
    walk(fragments[i]!);
    path.pop();
    used[i] = false;
  }
  return found;
}
