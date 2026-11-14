import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";
import { deckRunReducer, createDailyRun, type DeckRunAction, type DeckRunState } from "@wr/engine";
import { nextMove } from "../../../../packages/engine/scripts/sim-bot";
import { authenticate } from "./auth";
import { createPlayer, dailySeed, dailyStatus, leaderboard, renamePlayer, startDaily, submitDaily, type Deps } from "./daily";
import { checkName } from "./names";
import { createMemoryStore, type Player } from "./store";
import { loadWords } from "./words";

const DATA = join(fileURLToPath(import.meta.url), "..", "..", "..", "..", "..", "packages", "words", "data");
const words = await loadWords(DATA);

let clock = Date.parse("2026-11-13T12:00:00Z");
let deps: Deps;

beforeEach(() => {
  clock = Date.parse("2026-11-13T12:00:00Z");
  deps = { store: createMemoryStore(), words, secret: "test-secret", now: () => clock };
});

async function newPlayer(name = "Tester"): Promise<{ player: Player; token: string }> {
  const res = await createPlayer(deps, { name });
  expect(res.status).toBe(201);
  const { id, token } = res.body as { id: string; token: string };
  return { player: (await deps.store.getPlayer(id))!, token };
}

/** Plays the day's run with the simulation bot; `stopAfter` cuts the log short. */
function playRun(seed: string, stopAfter = Infinity): DeckRunAction[] {
  let run: DeckRunState = createDailyRun(words.ctx, seed);
  const actions: DeckRunAction[] = [];
  const step = (a: DeckRunAction) => {
    actions.push(a);
    run = deckRunReducer(run, a, words.ctx);
  };
  for (let guard = 0; guard < 500 && run.phase !== "won" && run.phase !== "lost" && actions.length < stopAfter; guard++) {
    if (run.phase === "cleared") step({ type: "continue" });
    else if (run.phase === "shop") step({ type: "leave-shop" });
    else {
      const moves = nextMove(run.level, words.ctx.dict);
      if (!moves) break;
      for (const action of moves) step({ type: "level", action });
    }
  }
  return actions;
}

const startedSeed = async (player: Player) => (await startDaily(deps, player)).body as { date: string; seed: string };

describe("players", () => {
  it("creates a player whose token authenticates, and only that token", async () => {
    const { player, token } = await newPlayer();
    expect(await authenticate(`Bearer ${player.id}.${token}`, deps.store)).toEqual(player);
    expect(await authenticate(`Bearer ${player.id}.${token.slice(0, -2)}xx`, deps.store)).toBeNull();
    expect(await authenticate(null, deps.store)).toBeNull();
    expect(player.tokenHash).not.toContain(token);
  });

  it("checks names", async () => {
    expect((await createPlayer(deps, { name: "ab" })).status).toBe(400);
    expect((await createPlayer(deps, { name: "<script>" })).status).toBe(400);
    expect((await createPlayer(deps, {})).status).toBe(400);
    expect(checkName("  Word   Nerd ")).toEqual({ ok: true, name: "Word Nerd" });
    // Leetspeak and spacing don't get past the filter...
    expect(checkName("sh1t head")).toEqual({ ok: false, error: "not-allowed" });
    expect(checkName("f u c k")).toEqual({ ok: false, error: "not-allowed" });
    // ...but innocent names that contain a bad word do.
    for (const ok of ["Cassandra", "Scunthorpe", "Assassin", "Grassy Knoll", "Dickens"]) expect(checkName(ok)).toMatchObject({ ok: true });

    const { player } = await newPlayer();
    expect((await renamePlayer(deps, player, { name: "Renamed" })).status).toBe(200);
    expect((await deps.store.getPlayer(player.id))!.name).toBe("Renamed");
  });
});

describe("the daily run", () => {
  it("gives everyone the same secret-derived seed for the UTC day", async () => {
    const a = await newPlayer("Alice");
    const b = await newPlayer("Bobby");
    const sa = await startedSeed(a.player);
    const sb = await startedSeed(b.player);
    expect(sa).toMatchObject({ date: "2026-11-13", seed: dailySeed("test-secret", "2026-11-13") });
    expect(sb.seed).toBe(sa.seed);
    clock += 24 * 3600 * 1000;
    expect((await startedSeed(a.player)).seed).not.toBe(sa.seed);
  });

  it("starting twice resumes the same attempt", async () => {
    const { player } = await newPlayer();
    const first = (await startDaily(deps, player)).body as { startedAt: number };
    clock += 60_000;
    const second = (await startDaily(deps, player)).body as { startedAt: number };
    expect(second.startedAt).toBe(first.startedAt);
  });

  it("replays a submitted run, ranks it, and refuses a second submission", async () => {
    const { player } = await newPlayer();
    const { date, seed } = await startedSeed(player);
    const actions = playRun(seed);

    const res = await submitDaily(deps, player, { date, actions });
    expect(res.status).toBe(200);
    const body = res.body as { result: { levelsCleared: number; totalScore: number; ranked: boolean }; rank: number };
    expect(body.result.ranked).toBe(true);
    expect(body.rank).toBe(1);
    expect(body.result.totalScore).toBeGreaterThan(0);

    const again = await submitDaily(deps, player, { date, actions });
    expect(again.status).toBe(409);

    const status = (await dailyStatus(deps, player)).body as { started: boolean; rank: number };
    expect(status).toMatchObject({ started: true, rank: 1 });
  });

  it("rejects runs that weren't started, aren't finished or are tampered with", async () => {
    const { player } = await newPlayer();
    expect((await submitDaily(deps, player, { date: "2026-11-13", actions: [] })).status).toBe(404);

    const { date, seed } = await startedSeed(player);
    expect((await submitDaily(deps, player, { date, actions: playRun(seed, 5) })).status).toBe(422);
    expect((await submitDaily(deps, player, { date, actions: [{ type: "hack" }] })).status).toBe(422);
    expect((await submitDaily(deps, player, { date: "yesterday", actions: [] })).status).toBe(400);
    // Nothing was recorded, so the real run can still be submitted.
    expect((await submitDaily(deps, player, { date, actions: playRun(seed) })).status).toBe(200);
  });

  it("keeps a run played under changed rules off the board", async () => {
    const { player } = await newPlayer();
    const { date, seed } = await startedSeed(player);
    // The day started on other rules (e.g. before a deploy).
    const challenge = (await deps.store.getChallenge(date))!;
    challenge.rulesVersion = -1;
    const res = await submitDaily(deps, player, { date, actions: playRun(seed) });
    expect(res.body).toMatchObject({ result: { ranked: false }, rank: null });
    expect(((await leaderboard(deps, player, date)).body as { rows: unknown[] }).rows).toHaveLength(0);
  });
});

describe("the leaderboard", () => {
  it("orders by levels cleared, then points, then finish time, and marks your row", async () => {
    const store = deps.store;
    const add = async (name: string, levelsCleared: number, totalScore: number, finishedAt: number) => {
      const { player } = await newPlayer(name);
      await store.ensureChallenge({ date: "2026-11-13", seed: "s", rulesVersion: 1, dictVersion: words.dictVersion });
      await store.startAttempt("2026-11-13", player.id, 0);
      await store.finishAttempt("2026-11-13", player.id, {
        finishedAt,
        levelsCleared,
        totalScore,
        won: false,
        bestWord: null,
        ranked: true,
        actions: [],
      });
      return player;
    };
    await add("Third", 5, 900, 3);
    await add("First", 7, 400, 5);
    const me = await add("Second", 5, 1200, 9);
    await add("Fourth", 5, 900, 4);

    const body = (await leaderboard(deps, me, "2026-11-13")).body as { rows: { name: string; rank: number; you: boolean }[] };
    expect(body.rows.map((r) => r.name)).toEqual(["First", "Second", "Third", "Fourth"]);
    expect(body.rows.map((r) => r.rank)).toEqual([1, 2, 3, 4]);
    expect(body.rows.find((r) => r.you)?.name).toBe("Second");
    expect(JSON.stringify(body)).not.toContain(me.id);
  });

  it("won't show a future day", async () => {
    expect((await leaderboard(deps, null, "2026-11-14")).status).toBe(400);
    expect((await leaderboard(deps, null, "2026-11-12")).status).toBe(200);
  });
});
