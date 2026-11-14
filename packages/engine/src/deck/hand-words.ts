// Every word a deck-mode hand can spell, wild tiles included. Used by the
// simulation bots and the debug panel. A wild tile's letters can be anything,
// so the search walks a trie of the dictionary and lets each "?" follow every
// branch, which still cuts off dead ends as early as the plain prefix search.
import type { Tile } from "../board/types";
import type { Dictionary } from "../dictionary";
import { spellTiles } from "./level";

interface TrieNode {
  next: Map<string, TrieNode>;
  /** The accepted word ending here, if any. */
  word: string | null;
}

const tries = new WeakMap<Dictionary, TrieNode>();

function trieFor(dict: Dictionary): TrieNode {
  let root = tries.get(dict);
  if (!root) {
    root = { next: new Map(), word: null };
    for (const w of [...dict.accept].sort()) {
      let node = root;
      for (const ch of w) {
        let child = node.next.get(ch);
        if (!child) node.next.set(ch, (child = { next: new Map(), word: null }));
        node = child;
      }
      node.word = w;
    }
    tries.set(dict, root);
  }
  return root;
}

/** The trie nodes reached by spelling `pattern` from each of `nodes`; "?" matches any letter. */
function advance(nodes: readonly TrieNode[], pattern: string): TrieNode[] {
  let current = nodes as TrieNode[];
  for (const ch of pattern) {
    const reached: TrieNode[] = [];
    for (const node of current) {
      if (ch === "?") for (const child of node.next.values()) reached.push(child);
      else {
        const child = node.next.get(ch);
        if (child) reached.push(child);
      }
    }
    current = reached;
    if (current.length === 0) break;
  }
  return current;
}

export interface HandWordPath {
  /** Tile ids in play order. */
  tileIds: number[];
  /** Words this order spells, alphabetical, at most `wordsPerPath` of them. */
  words: string[];
}

/**
 * Every ordered selection of 1..maxTiles tiles from `ids` that spells at least
 * one accepted word. Wild tiles stand for any letters. A selection that's all
 * wild can match thousands of words, so `wordsPerPath` caps how many are kept.
 */
export function handWordPaths(
  tiles: Readonly<Record<number, Tile>>,
  ids: readonly number[],
  dict: Dictionary,
  maxTiles: number,
  wordsPerPath = Infinity,
): HandWordPath[] {
  const pieces = new Map(ids.map((id) => [id, spellTiles(tiles, [id])]));
  const out: HandWordPath[] = [];
  const path: number[] = [];

  const walk = (nodes: TrieNode[]) => {
    const words: string[] = [];
    for (const node of nodes) {
      if (node.word) words.push(node.word);
      if (words.length >= wordsPerPath) break;
    }
    if (words.length > 0) out.push({ tileIds: path.slice(), words });
    if (path.length === maxTiles) return;
    for (const id of ids) {
      if (path.includes(id)) continue;
      const reached = advance(nodes, pieces.get(id)!);
      if (reached.length === 0) continue;
      path.push(id);
      walk(reached);
      path.pop();
    }
  };

  const root = trieFor(dict);
  for (const id of ids) {
    const reached = advance([root], pieces.get(id)!);
    if (reached.length === 0) continue;
    path.push(id);
    walk(reached);
    path.pop();
  }
  return out;
}
