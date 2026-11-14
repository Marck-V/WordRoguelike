import { describe, expect, it } from "vitest";
import { createDictionary, createRng, enumerateWords, handWordPaths, type Tile } from "../src";
import { handOptions } from "../scripts/sim-bot";
import { createHandLevel } from "../src";
import { loadData } from "./load-data";

const small = createDictionary({ accept: ["ab", "abba", "abcd", "cdab", "end", "ending", "zz"], common: [], version: "t" });
const byId = (tiles: Tile[]) => Object.fromEntries(tiles.map((t) => [t.id, t]));

describe("handWordPaths", () => {
  it("matches enumerateWords exactly on hands without wild tiles", () => {
    const { dict, targets } = loadData();
    const rng = createRng("hand-words");
    const fragments = targets.flatMap((t) => t.splits[0]!);
    for (let n = 0; n < 20; n++) {
      const tiles: Tile[] = Array.from({ length: 8 }, (_, id) => ({ id, text: rng.pick(fragments) }));
      const expected = new Map<string, string[]>();
      for (const [word, paths] of enumerateWords(tiles.map((t) => t.text), dict, 4)) {
        expected.set(word, paths.map((p) => p.join(",")).sort());
      }
      const actual = new Map<string, string[]>();
      for (const { tileIds, words } of handWordPaths(byId(tiles), tiles.map((t) => t.id), dict, 4)) {
        for (const w of words) actual.set(w, [...(actual.get(w) ?? []), tileIds.join(",")]);
      }
      for (const v of actual.values()) v.sort();
      expect(actual).toEqual(expected);
    }
  });

  it("lets every letter of a wild tile match anything", () => {
    const tiles: Tile[] = [
      { id: 0, text: "ab" },
      { id: 1, text: "qq", mod: "wildcard" },
    ];
    const paths = handWordPaths(byId(tiles), [0, 1], small, 4);
    expect(paths).toEqual([
      { tileIds: [0], words: ["ab"] },
      { tileIds: [0, 1], words: ["abba", "abcd"] },
      { tileIds: [1], words: ["ab", "zz"] },
      { tileIds: [1, 0], words: ["cdab"] },
    ]);
  });

  it("caps the words kept per tile order", () => {
    const tiles: Tile[] = [{ id: 0, text: "qq", mod: "wildcard" }];
    expect(handWordPaths(byId(tiles), [0], small, 4, 1)).toEqual([{ tileIds: [0], words: ["ab"] }]);
  });
});

describe("the sim bot", () => {
  it("sees words that need a wild tile", () => {
    const deck: Tile[] = [
      { id: 0, text: "ab" },
      { id: 1, text: "xx", mod: "wildcard" },
    ];
    const level = createHandLevel({ deck, targetScore: 1000, relics: [], boss: null, rng: createRng("bot") });
    const words = handOptions(level, small).map((o) => o.word).sort();
    expect(words).toEqual(["ab", "abba", "abcd", "cdab", "zz"]);
  });
});
