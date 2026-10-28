import { describe, expect, it } from "vitest";
import { createRng, DEFAULT_BOARD_CONFIG, enumerateWords, generateBoard, legalSplits } from "../src";
import { loadData } from "./load-data";

const { dict, targets } = loadData();

describe("createRng", () => {
  it("repeats for the same seed parts and diverges otherwise", () => {
    const seq = (...parts: (string | number)[]) => {
      const rng = createRng(...parts);
      return Array.from({ length: 5 }, () => rng.int(1000));
    };
    expect(seq("abc", 1, 2)).toEqual(seq("abc", 1, 2));
    expect(seq("abc", 1, 2)).not.toEqual(seq("abc", 1, 3));
  });
});

describe("legalSplits", () => {
  it("only produces 2-4 letter fragments that rebuild the word", () => {
    const splits = legalSplits("caterpillar", 4, 2, 4);
    expect(splits.length).toBeGreaterThan(0);
    for (const s of splits) {
      expect(s.join("")).toBe("caterpillar");
      for (const f of s) expect(f.length).toBeGreaterThanOrEqual(2), expect(f.length).toBeLessThanOrEqual(4);
    }
  });

  it("rejects fragments without a vowel by default", () => {
    expect(legalSplits("basketball", 4, 2, 4).flat()).not.toContain("ll");
    expect(legalSplits("abcdefghijkl", 4, 2, 4, () => true)).toHaveLength(19);
  });
});

describe("enumerateWords", () => {
  it("matches a brute-force search over every ordered tile sequence", () => {
    for (const seed of ["enum-a", "enum-b"]) {
      const fragments = generateBoard(dict, targets, { seed }).tiles.map((t) => t.text);
      const brute = new Set<string>();
      const walk = (path: number[], spelled: string) => {
        if (path.length > 0 && dict.accept.has(spelled)) brute.add(spelled);
        if (path.length === DEFAULT_BOARD_CONFIG.maxTilesPerWord) return;
        fragments.forEach((f, i) => {
          if (!path.includes(i)) walk([...path, i], spelled + f);
        });
      };
      walk([], "");
      const found = enumerateWords(fragments, dict, DEFAULT_BOARD_CONFIG.maxTilesPerWord);
      expect([...found.keys()].sort()).toEqual([...brute].sort());
    }
  });
});

describe("generateBoard", () => {
  it("is deterministic for the same seed, round, level and reroll", () => {
    const opts = { seed: "det", round: 2, level: 1, rerollCount: 0 };
    expect(generateBoard(dict, targets, opts)).toEqual(generateBoard(dict, targets, opts));
    expect(generateBoard(dict, targets, { ...opts, rerollCount: 1 }).tiles).not.toEqual(
      generateBoard(dict, targets, opts).tiles,
    );
  });

  it("meets the hard constraints and keeps targets findable by tile id", () => {
    const { targetCount, fragmentsPerTarget } = DEFAULT_BOARD_CONFIG;
    for (let i = 0; i < 200; i++) {
      const board = generateBoard(dict, targets, { seed: `constraints-${i}` });
      expect(board.valid).toBe(true);
      expect(board.tiles).toHaveLength(targetCount * fragmentsPerTarget);
      expect(new Set(board.tiles.map((t) => t.text)).size).toBe(board.tiles.length);
      for (const tile of board.tiles) expect(tile.text).toMatch(/^[a-z]{2,4}$/);
      expect(board.stats.deadTiles).toBeLessThanOrEqual(DEFAULT_BOARD_CONFIG.maxDeadTiles);

      for (const target of board.targets) {
        expect(target.tileIds.map((id) => board.tiles[id]!.text).join("")).toBe(target.word);
        const entry = board.words.find((w) => w.word === target.word);
        expect(entry?.isTarget).toBe(true);
        expect(entry?.paths).toContainEqual(target.tileIds);
      }
    }
  });
});
