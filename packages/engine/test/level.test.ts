import { describe, expect, it } from "vitest";
import { createLevel, generateBoard, levelReducer, type LevelAction, type LevelState } from "../src";
import { loadData } from "./load-data";

const { dict, targets } = loadData();
const board = generateBoard(dict, targets, { seed: "level-test" });

const play = (state: LevelState, ...actions: LevelAction[]) =>
  actions.reduce((s, a) => levelReducer(s, a, dict), state);
const selectAll = (ids: number[]): LevelAction[] => ids.map((tileId) => ({ type: "select", tileId }));

describe("levelReducer", () => {
  it("scores a hidden target with the 4-tile base plus the target bonus", () => {
    const target = board.targets[0]!;
    const s = play(createLevel(board), ...selectAll(target.tileIds), { type: "submit" });
    expect(s.found).toHaveLength(1);
    expect(s.found[0]).toMatchObject({ word: target.word, isTarget: true });
    expect(s.score).toBe(8 + 8);
    expect(s.submissionsLeft).toBe(7);
    expect(s.selected).toEqual([]);
  });

  it("rejects non-words and repeats without spending a submission", () => {
    const extra = board.words.find((w) => !w.isTarget)!;
    let s = play(createLevel(board), ...selectAll(extra.paths[0]!), { type: "submit" });
    s = play(s, ...selectAll(extra.paths[0]!), { type: "submit" });
    expect(s.lastRejection).toBe("already-found");
    expect(s.submissionsLeft).toBe(7);

    const nonsense = board.tiles.map((t) => t.id).find((id) => !dict.accept.has(board.tiles[id]!.text))!;
    s = play(s, { type: "clear" }, { type: "select", tileId: nonsense }, { type: "submit" });
    expect(s.lastRejection).toBe("not-a-word");
    expect(s.submissionsLeft).toBe(7);
  });

  it("wins at the target and loses when submissions run out", () => {
    let s = createLevel(board);
    for (const t of board.targets) s = play(s, ...selectAll(t.tileIds), { type: "submit" });
    expect(s.status).toBe("won");

    const unreachable = { ...createLevel(board), targetScore: 10_000 };
    const words = board.words.filter((w) => !w.isTarget).slice(0, 8);
    s = unreachable;
    for (const w of words) s = play(s, ...selectAll(w.paths[0]!), { type: "submit" });
    expect(s.status).toBe("lost");
  });
});
