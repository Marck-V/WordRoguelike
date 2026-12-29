import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { type DeckRunAction } from "@wr/engine";
import { nextMove } from "../../../../packages/engine/scripts/sim-bot";
import { advance, compareProgress, makeRoom, outcome, project, type Room, type DuelView } from "./duel";
import { duelRequest } from "./duelStore";
import { loadWords } from "./words";

const words = await loadWords(fileURLToPath(new URL("../../../../packages/words/data/", import.meta.url)));
const a = { id: "a", name: "Alice", tokenHash: "secret" };
const b = { ...a, id: "b", name: "Bob" };
const c = { ...a, id: "c" };
const act = (room: Room, p: typeof a, body: Record<string, unknown>, now = 6000) => advance(room, p, body, words, now);
function start() {
  const room = makeRoom(a, "classic", words, 1000);
  room.seed = "classic-duel-test";
  act(room, b, { op: "join" }, 1000);
  for (const p of [a, b]) act(room, p, { op: "ready", ready: true }, 1000);
  return room;
}

describe("Classic Duel", () => {
  it("orders by levels, then score, including double wins and exact draws", () => {
    const score = (levelsCleared: number, totalScore: number) => ({ levelsCleared, totalScore });
    expect(compareProgress(score(4, 100), score(3, 900))).toBeGreaterThan(0);
    expect(compareProgress(score(4, 100), score(4, 110))).toBeLessThan(0);
    expect(compareProgress(score(12, 200), score(12, 100))).toBeGreaterThan(0);
    expect(compareProgress(score(12, 200), score(12, 200))).toBe(0);
  });
  it("gates the start and hides hands until a player's run ends", () => {
    const room = start();
    expect(project(room, a.id, 2000).run).toBeNull();
    expect(() => act(room, a, { op: "move", sequence: 0, actions: [] }, 3500)).toThrow();
    expect(() => act(room, c, { op: "join" })).toThrow();
    expect(() => project(room, c.id, 6000)).toThrow();
    const view = project(room, a.id, 6000);
    expect(view.run).toEqual(project(room, b.id, 6000).run);
    expect(view.rival?.run).toBeNull();
    expect(view.rival?.progress).not.toHaveProperty("hand");
    expect(view.run?.config.excludedBosses).toContain("time-limit");
    expect(() => act(room, a, { op: "move", sequence: 0, actions: [{ type: "score", score: 500 }] })).toThrow();
    const move = {
      op: "move",
      sequence: 0,
      actions: [{ type: "level", action: { type: "select", tileId: view.run!.level.hand[0] } }],
    };
    act(room, a, move);
    act(room, a, move);
    expect(project(room, a.id, 6000).sequence).toBe(1);
    expect(project(room, b.id, 30000).rival?.connected).toBe(false);
    expect(outcome(room, b.id)).toBeNull();
    act(room, a, { op: "poll" }, 31000);
    expect(project(room, b.id, 31000).rival?.connected).toBe(true);
  });
  it("plays both sides through the engine, unlocking spectating and drawing regardless of finish time", () => {
    let room = start();
    for (const player of [a, b]) {
      for (let i = 0; i < 500; i++) {
        const { run, sequence } = project(room, player.id, 6000);
        if (!run || run.phase === "lost" || run.phase === "won") break;
        const actions: DeckRunAction[] =
          run.phase === "shop"
            ? [{ type: "leave-shop" }]
            : run.phase === "cleared"
              ? [{ type: "continue" }]
              : nextMove(run.level, words.ctx.dict)!.map((action) => ({ type: "level", action }));
        act(room, player, { op: "move", sequence, actions }, player === a ? 6000 : 90000);
        room = JSON.parse(JSON.stringify(room));
      }
      if (player === a) {
        expect(project(room, a.id, 6500).rival?.run).toBeTruthy();
        expect(project(room, b.id, 6500).rival?.run).toBeNull();
        expect(outcome(room, a.id)).toBeNull();
      }
    }
    expect(outcome(room, a.id)).toBe("Draw");
  });
  it("keeps history private and reserves one fresh rematch for both players", async () => {
    const send = async (p: typeof a, op: string, code?: string) =>
      (await duelRequest(p, { op, code, deck: "random" }, words)) as DuelView;
    const { code } = await send(a, "create");
    await send(b, "join", code);
    await expect(send(c, "poll", code)).rejects.toThrow();
    expect((await send(a, "forfeit", code)).result).toBe("Defeat");
    expect((await send(b, "poll", code)).result).toBe("Victory");
    const rematch = await send(b, "rematch", code);
    expect(rematch.code).not.toBe(code);
    expect((await send(a, "rematch", code)).code).toBe(rematch.code);
    expect(await duelRequest(c, { op: "list" }, words)).toEqual([]);
  });
});
