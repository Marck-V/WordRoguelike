import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { createDeckRun, deckRunReducer, handWordPaths, type DeckRunAction, type DeckRunState } from "@wr/engine";
import { loadData } from "../../../../packages/engine/test/load-data";
import { addUnlocks, finishRun, loadSave, openSaveDb, putActiveRun, putSettings, replaceSave } from "./db";
import { buildSaveFile, parseSaveFile } from "./saveFile";
import { applyRunToStats, favoriteRelic, newUnlocks, recordFromRun } from "./stats";
import { EMPTY_SAVE, EMPTY_STATS, type RunRecord } from "./types";

const ctx = loadData();

/** Plays the first 2-tile word in the hand. */
function playAWord(run: DeckRunState): { run: DeckRunState; word: string } {
  const path = handWordPaths(run.level.tiles, run.level.hand, ctx.dict, 4, 1).find((p) => p.tileIds.length === 2)!;
  const actions: DeckRunAction[] = [
    ...path.tileIds.map((tileId): DeckRunAction => ({ type: "level", action: { type: "select", tileId } })),
    { type: "level", action: { type: "play" } },
  ];
  return { run: actions.reduce((r, a) => deckRunReducer(r, a, ctx), run), word: path.words[0]! };
}

/** A run that cleared its first level with one word, then ended. */
function finishedRun(seed: string): { run: DeckRunState; word: string } {
  const start = createDeckRun(ctx, seed, "classic");
  const { run, word } = playAWord({ ...start, level: { ...start.level, targetScore: 1 } });
  return { run: { ...run, phase: "lost" }, word };
}

const record = (overrides: Partial<RunRecord> = {}): RunRecord => ({
  seed: "s",
  won: false,
  abandoned: false,
  totalScore: 100,
  roundReached: 2,
  levelsCleared: 3,
  wordsFound: 12,
  relics: ["gerund", "thrift"],
  bestWord: { word: "ending", score: 20 },
  startedAt: 1,
  endedAt: 2,
  dictVersion: "v",
  ...overrides,
});

describe("stats", () => {
  it("builds a record from a finished run", () => {
    const { run, word } = finishedRun("stats-record");
    const r = recordFromRun(run, { startedAt: 10, endedAt: 20, dictVersion: "v" });
    expect(r.seed).toBe("stats-record");
    expect(r.mode).toBe("deck");
    expect(r.won).toBe(false);
    expect(r.levelsCleared).toBe(1);
    expect(r.bestWord?.word).toBe(word);
  });

  it("counts the level in progress when a run is abandoned mid-level", () => {
    const { run, word } = playAWord(createDeckRun(ctx, "stats-abandon", "classic"));
    expect(run.phase).toBe("level");
    const r = recordFromRun(run, { startedAt: 1, endedAt: 2, dictVersion: "v", abandoned: true });
    expect(r.totalScore).toBe(run.level.score);
    expect(r.wordsFound).toBe(1);
    expect(r.bestWord?.word).toBe(word);
  });

  it("accumulates totals and keeps bests", () => {
    let stats = applyRunToStats(EMPTY_STATS, record());
    stats = applyRunToStats(stats, record({ won: true, totalScore: 50, roundReached: 8, relics: ["thrift"], bestWord: { word: "ab", score: 5 } }));
    expect(stats).toMatchObject({ totalRuns: 2, wins: 1, bestScore: 100, bestRound: 8, totalWordsFound: 24, totalLevelsCleared: 6 });
    expect(stats.bestWord).toEqual({ word: "ending", score: 20 });
    expect(stats.relicPicks).toEqual({ gerund: 1, thrift: 2 });
    expect(favoriteRelic(stats)).toBe("thrift");
    expect(favoriteRelic(EMPTY_STATS)).toBeNull();
  });

  it("only unlocks relics not seen before", () => {
    const now = 5;
    expect(newUnlocks([{ relicId: "gerund", unlockedAt: 1 }], ["gerund", "thrift"], now)).toEqual([
      { relicId: "thrift", unlockedAt: now },
    ]);
  });
});

describe("save files", () => {
  const data = {
    ...EMPTY_SAVE,
    history: [record()],
    stats: applyRunToStats(EMPTY_STATS, record()),
    settings: { bossTimeLimits: false, sound: false },
    unlocks: [{ relicId: "gerund", unlockedAt: 3 }],
    activeRun: { run: createDeckRun(ctx, "export-run", "classic"), startedAt: 1, levelElapsedMs: 500, dictVersion: "v" },
  };

  it("round-trips through JSON", () => {
    const parsed = parseSaveFile(JSON.stringify(buildSaveFile(data, 99)));
    expect(parsed).toEqual({ ok: true, data, warnings: [] });
  });

  it("preserves appearance preferences and ignores unsupported values", () => {
    const file = buildSaveFile(data, 99);
    const settings = { ...data.settings, theme: "light", compactRelics: true, refined: false, grain: 2.5 };
    expect(parseSaveFile(JSON.stringify({ ...file, settings }))).toMatchObject({ ok: true, data: { settings } });
    const invalid = { ...data.settings, theme: "night", grain: 20, compactRelics: 1, refined: "yes" };
    expect(parseSaveFile(JSON.stringify({ ...file, settings: invalid }))).toEqual({ ok: true, data, warnings: [] });
  });

  it("round-trips a deck-mode run in progress", () => {
    const deckData = { ...data, activeRun: { ...data.activeRun, run: createDeckRun(ctx, "export-deck", "gerund") } };
    const parsed = parseSaveFile(JSON.stringify(buildSaveFile(deckData, 1)));
    expect(parsed).toEqual({ ok: true, data: deckData, warnings: [] });
  });

  it("records deck runs with their mode and starter deck", () => {
    const r = recordFromRun(createDeckRun(ctx, "deck-record", "latinate"), { startedAt: 1, endedAt: 2, dictVersion: "v", abandoned: true });
    expect(r).toMatchObject({ mode: "deck", starterDeck: "latinate", abandoned: true, levelsCleared: 0 });
  });

  it("rejects files that aren't saves", () => {
    expect(parseSaveFile("not json")).toMatchObject({ ok: false });
    expect(parseSaveFile(JSON.stringify({ hello: 1 }))).toMatchObject({ ok: false });
    expect(parseSaveFile(JSON.stringify({ ...buildSaveFile(data, 1), version: 999 }))).toMatchObject({ ok: false });
  });

  it("drops unreadable parts with a warning instead of failing", () => {
    const file = { ...buildSaveFile(data, 1), history: [record(), { seed: 3 }], activeRun: { run: "nope" } };
    const parsed = parseSaveFile(JSON.stringify(file));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.data.history).toHaveLength(1);
    expect(parsed.data.activeRun).toBeNull();
    expect(parsed.warnings).toHaveLength(2);
  });

  it("ignores unknown stat fields", () => {
    const file = { ...buildSaveFile(data, 1), stats: { totalRuns: 4, evil: "x", wins: "lots" } };
    const parsed = parseSaveFile(JSON.stringify(file));
    expect(parsed.ok && parsed.data.stats).toEqual({ ...EMPTY_STATS, relicPicks: {}, totalRuns: 4 });
  });
});

describe("IndexedDB storage", () => {
  let n = 0;
  const freshDb = () => openSaveDb(`test-${n++}`);

  it("starts empty", async () => {
    expect(await loadSave(await freshDb())).toEqual(EMPTY_SAVE);
  });

  it("saves the active run, then finishing it moves it into history", async () => {
    const db = await freshDb();
    const active = { run: createDeckRun(ctx, "db-run", "classic"), startedAt: 1, levelElapsedMs: 0, dictVersion: "v" };
    await putActiveRun(db, active);
    expect((await loadSave(db)).activeRun).toEqual(active);

    const stats = applyRunToStats(EMPTY_STATS, record());
    await finishRun(db, record(), stats);
    const save = await loadSave(db);
    expect(save.activeRun).toBeNull();
    expect(save.history).toEqual([record()]);
    expect(save.stats).toEqual(stats);
  });

  it("stores settings and unlocks, and replaceSave overwrites everything", async () => {
    const db = await freshDb();
    await putSettings(db, { bossTimeLimits: false, sound: true });
    await addUnlocks(db, [{ relicId: "gerund", unlockedAt: 1 }]);
    await finishRun(db, record(), EMPTY_STATS);
    let save = await loadSave(db);
    expect(save.settings.bossTimeLimits).toBe(false);
    expect(save.unlocks).toHaveLength(1);

    await replaceSave(db, { ...EMPTY_SAVE, history: [record({ seed: "imported" })] });
    save = await loadSave(db);
    expect(save.history.map((r) => r.seed)).toEqual(["imported"]);
    expect(save.unlocks).toEqual([]);
    expect(save.settings).toEqual(EMPTY_SAVE.settings);
  });
});
