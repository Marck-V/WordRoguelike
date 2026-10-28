import { describe, expect, it } from "vitest";
import {
  applyTileMods,
  computeReward,
  createDictionary,
  createLevel,
  createRng,
  DEFAULT_RUN_CONFIG,
  levelReducer,
  NO_TILE_UPGRADES,
  RELICS,
  type Board,
  type LevelAction,
  type LevelState,
  type TileMod,
} from "../src";

// Hand-built board: tiles 0-3 spell hidden word "endingsx", tiles 4-7 spell
// "abbacdef". The dictionary accepts exactly the words the cases need.
const TILES = ["end", "ing", "sx", "zz", "ab", "ba", "cd", "ef"];
const dict = createDictionary({
  accept: ["end", "ending", "endingsxzz", "ab", "abba", "abbacdef", "cdab", "cdabef", "efabcd", "endab", "efab", "cdef"],
  common: [],
  version: "test",
});

function board(mods: Partial<Record<number, TileMod>> = {}, wildIndex?: number): Board {
  return {
    tiles: TILES.map((text, id) => ({ id, text, ...(mods[id] ? { mod: mods[id] } : {}), ...(mods[id] === "wildcard" ? { wildIndex } : {}) })),
    targets: [
      { word: "endingsxzz", tileIds: [0, 1, 2, 3] },
      { word: "abbacdef", tileIds: [4, 5, 6, 7] },
    ],
    words: [],
    stats: { extraWords: 0, weightedExtraWords: 0, crossWords: 0, deadTiles: 0, duplicateFragments: 0, maxHubShare: 0 },
    valid: true,
    attempts: 1,
    dictVersion: "test",
  };
}

function level(relics: string[] = [], b: Board = board()): LevelState {
  return { ...createLevel(b, undefined, relics), targetScore: 1_000_000 };
}

function submit(state: LevelState, tileIds: number[]): LevelState {
  const actions: LevelAction[] = [...tileIds.map((tileId) => ({ type: "select" as const, tileId })), { type: "submit" }];
  return actions.reduce((s, a) => levelReducer(s, a, dict), state);
}

const lastTotal = (s: LevelState) => s.found.at(-1)!.score.total;

describe("relics", () => {
  it("every relic has a unique id and a hook", () => {
    expect(new Set(RELICS.map((r) => r.id)).size).toBe(RELICS.length);
    for (const r of RELICS) expect(r.onWordScored ?? r.onLevelStart ?? r.onLevelEnd).toBeDefined();
  });

  // [relic, tiles to submit, expected total]
  const cases: [string, number[], number][] = [
    ["gerund", [0, 1], Math.round(2 * 1.5)], // "ending"
    ["open-vowel", [0], 1 * 3], // "end"
    ["short-stack", [4], 1 + 4], // "ab"
    ["long-game", [4, 5, 6, 7], (8 + 8) * 3], // hidden "abbacdef": base 8 + hidden 8, mult 1+2
    ["treasure-hunter", [4, 5, 6, 7], (8 + 8) * 2],
    ["crossroads", [0, 4], 2 * 3], // "endab" touches both hidden words
    ["doubles", [4, 5], 2 + 3], // "abba"
    ["opening-act", [6, 4], 2 * 2], // "cdab", first word
  ];
  it.each(cases)("%s scores tiles %j as %i", (relic, tiles, expected) => {
    expect(lastTotal(submit(level([relic]), tiles))).toBe(expected);
  });

  it("does nothing when its condition is not met", () => {
    expect(lastTotal(submit(level(["gerund"]), [0]))).toBe(1); // "end"
    expect(lastTotal(submit(level(["crossroads"]), [6, 7]))).toBe(2); // "cdef", one hidden word
    const second = submit(submit(level(["opening-act"]), [4]), [6, 4]);
    expect(lastTotal(second)).toBe(2);
  });

  it("rule-of-three adds +1 mult from the third 3-tile word on", () => {
    let s = level(["rule-of-three"]);
    s = submit(s, [6, 4, 7]); // cdabef
    s = submit(s, [7, 4, 6]); // efabcd
    expect(lastTotal(s)).toBe(4);
    s = submit(s, [4]); // "ab", 1 tile: doesn't count
    expect(lastTotal(s)).toBe(1);
    expect(s.relicMemory["rule-of-three"]).toBe(2);

    // The board has only two 3-tile words, so start a level with two already counted.
    const third = submit({ ...level(["rule-of-three"]), relicMemory: { "rule-of-three": 2 } }, [6, 4, 7]);
    expect(lastTotal(third)).toBe(4 * 2);
    const after = submit(third, [6, 4]); // "cdab", 2 tiles: mult stays for the rest of the level
    expect(lastTotal(after)).toBe(2 * 2);
  });

  it("goldsmith adds +1 mult per gold tile", () => {
    const s = submit(level(["goldsmith"], board({ 4: "gold" })), [4]);
    expect(lastTotal(s)).toBe(1 * 2 * 2); // gold doubles base, goldsmith +1 mult
  });

  it("deep-pockets adds a submission at level start", () => {
    expect(level(["deep-pockets"]).submissionsLeft).toBe(9);
  });

  it("thrift pays a coin per unused submission", () => {
    const s = { ...level(["thrift"]), score: 50, targetScore: 50, submissionsLeft: 3 };
    expect(computeReward(DEFAULT_RUN_CONFIG, "small", s).relics).toBe(3);
  });

  it("applies phases in order: base multipliers, bonus, then mult", () => {
    // "ab": base 1 ×3 (open-vowel) = 3, +4 bonus (short-stack) = 7, ×2 (opening-act) = 14
    expect(lastTotal(submit(level(["opening-act", "short-stack", "open-vowel"]), [4]))).toBe(14);
  });
});

describe("tile mods", () => {
  it("gold doubles base points", () => {
    expect(lastTotal(submit(level([], board({ 6: "gold", 4: "gold" })), [6, 4]))).toBe(2 * 2 * 2);
  });

  it("glass adds a bonus once, then breaks", () => {
    const s = submit(level([], board({ 4: "glass" })), [4]);
    expect(lastTotal(s)).toBe(1 + 6);
    expect(s.broken).toEqual([4]);
    expect(levelReducer(s, { type: "select", tileId: 4 }, dict).selected).toEqual([]);
  });

  it("wildcard matches any letter at its position", () => {
    // "cd" with a wildcard at index 1 reads "c?"; "c?ab" -> "cdab"
    const s = submit(level([], board({ 6: "wildcard" }, 1)), [6, 4]);
    expect(s.found.at(-1)!.word).toBe("cdab");
  });

  it("assigns upgrades to distinct tiles, deterministically", () => {
    const upgrades = { ...NO_TILE_UPGRADES, gold: 2, glass: 1, wildcard: 1 };
    const a = applyTileMods(board(), upgrades, createRng("mods"));
    expect(a).toEqual(applyTileMods(board(), upgrades, createRng("mods")));
    const mods = a.tiles.map((t) => t.mod).filter(Boolean);
    expect(mods.sort()).toEqual(["glass", "gold", "gold", "wildcard"]);
  });
});
