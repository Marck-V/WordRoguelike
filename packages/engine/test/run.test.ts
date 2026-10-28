import { describe, expect, it } from "vitest";
import {
  createRun,
  DEFAULT_RUN_CONFIG,
  levelKind,
  runReducer,
  summarizeRun,
  type RunAction,
  type RunState,
} from "../src";
import { loadData } from "./load-data";

const ctx = loadData();
const easy = { ...DEFAULT_RUN_CONFIG, rounds: 2, baseTargetShare: 0.1, roundTargetGrowth: 0 };

const act = (run: RunState, ...actions: RunAction[]) => actions.reduce((r, a) => runReducer(r, a, ctx), run);

/** Submits hidden targets until the level ends. */
function clearLevel(run: RunState): RunState {
  for (const target of run.level.board.targets) {
    if (run.phase !== "level") break;
    run = act(
      run,
      ...target.tileIds.map((tileId): RunAction => ({ type: "level", action: { type: "select", tileId } })),
      { type: "level", action: { type: "submit" } },
    );
  }
  return run;
}

describe("runReducer", () => {
  it("advances small, big, boss, then the next round, paying currency for each clear", () => {
    let run = createRun(ctx, "run-progress", easy);
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      seen.push(`${run.round}:${levelKind(run)}`);
      run = clearLevel(run);
      expect(run.phase).toBe("cleared");
      run = act(run, { type: "continue" });
    }
    expect(seen).toEqual(["0:small", "0:big", "0:boss", "1:small"]);
    expect(run.history).toHaveLength(4);
    expect(run.currency).toBe(run.history.reduce((s, r) => s + r.reward!.total, 0));
    expect(run.history[0]!.reward!.clear).toBe(DEFAULT_RUN_CONFIG.clearReward.small);
  });

  it("raises the target share by round and level kind", () => {
    const run = createRun(ctx, "run-targets");
    const base = run.level.targetScore;
    expect(base).toBeGreaterThan(0);
    const later = { ...DEFAULT_RUN_CONFIG, baseTargetShare: DEFAULT_RUN_CONFIG.baseTargetShare + 0.3 };
    expect(createRun(ctx, "run-targets", later).level.targetScore).toBeGreaterThan(base);
  });

  it("builds the same boards from the same seed", () => {
    const a = clearLevel(createRun(ctx, "run-det", easy));
    const b = clearLevel(createRun(ctx, "run-det", easy));
    expect(act(a, { type: "continue" }).level.board).toEqual(act(b, { type: "continue" }).level.board);
  });

  it("ends the run when a target is missed", () => {
    let run = createRun(ctx, "run-lose");
    run = { ...run, level: { ...run.level, targetScore: 10_000 } };
    for (const word of run.level.board.words.filter((w) => !w.isTarget).slice(0, 8)) {
      run = act(
        run,
        ...word.paths[0]!.map((tileId): RunAction => ({ type: "level", action: { type: "select", tileId } })),
        { type: "level", action: { type: "submit" } },
      );
    }
    expect(run.phase).toBe("lost");
    expect(run.history.at(-1)!.reward).toBeNull();
    expect(act(run, { type: "continue" })).toBe(run);
  });

  it("wins after the final boss and summarizes the run", () => {
    let run = createRun(ctx, "run-win", easy);
    for (let i = 0; i < easy.rounds * 3; i++) run = act(clearLevel(run), { type: "continue" });
    expect(run.phase).toBe("won");
    const summary = summarizeRun(run);
    expect(summary.levelsCleared).toBe(6);
    expect(summary.roundReached).toBe(2);
    expect(summary.currencyEarned).toBe(run.currency);
  });
});
