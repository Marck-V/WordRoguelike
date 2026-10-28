// A small hand-built board for exact scoring tests: tiles 0-3 spell hidden
// word "endingsxzz", tiles 4-7 spell "abbacdef". The dictionary accepts
// exactly the words the tests need.
import {
  createDictionary,
  createLevel,
  levelReducer,
  type BossId,
  type Board,
  type LevelAction,
  type LevelState,
  type TileMod,
} from "../src";

const TILES = ["end", "ing", "sx", "zz", "ab", "ba", "cd", "ef"];

export const dict = createDictionary({
  accept: ["end", "ending", "endingsxzz", "ab", "abba", "abbacdef", "cdab", "cdabef", "efabcd", "endab", "efab", "cdef"],
  common: [],
  version: "test",
});

export function board(mods: Partial<Record<number, TileMod>> = {}, wildIndex?: number): Board {
  return {
    tiles: TILES.map((text, id) => ({
      id,
      text,
      ...(mods[id] ? { mod: mods[id] } : {}),
      ...(mods[id] === "wildcard" ? { wildIndex } : {}),
    })),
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

/** A level on the fixture board with an unreachable target, so it never ends by winning. */
export function level(relics: string[] = [], b: Board = board(), boss: BossId | null = null): LevelState {
  return { ...createLevel(b, undefined, relics, boss), targetScore: 1_000_000 };
}

export function submit(state: LevelState, tileIds: number[]): LevelState {
  const actions: LevelAction[] = [...tileIds.map((tileId) => ({ type: "select" as const, tileId })), { type: "submit" }];
  return actions.reduce((s, a) => levelReducer(s, a, dict), state);
}

export const lastTotal = (s: LevelState) => s.found.at(-1)!.score.total;
