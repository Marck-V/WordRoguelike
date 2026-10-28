import type { Dictionary } from "../dictionary";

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
