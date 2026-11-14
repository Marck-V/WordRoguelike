"use client";

import { create } from "zustand";
import {
  createDailyRun,
  createDeckRun,
  createDictionary,
  createRun,
  deckRunReducer,
  parseWordList,
  RULES_VERSION,
  runReducer,
  type DeckRunAction,
  type RunAction,
  type RunContext,
  type StarterDeckId,
  type TargetEntry,
} from "@wr/engine";
import {
  addUnlocks,
  clearDaily,
  finishRun,
  loadDaily,
  loadSave,
  openSaveDb,
  putActiveRun,
  putDaily,
  putPlayer,
  putSettings,
  replaceSave,
  type SaveDb,
} from "@/persistence/db";
import { buildSaveFile, parseSaveFile, type ParseResult, type SaveFile } from "@/persistence/saveFile";
import { applyRunToStats, newUnlocks, recordFromRun } from "@/persistence/stats";
import {
  EMPTY_SAVE,
  isDeckRun,
  type AnyRun,
  type DailyRecord,
  type DailySubmission,
  type PlayerIdentity,
  type SaveData,
  type Settings,
} from "@/persistence/types";
import * as api from "./api";

interface GameStore {
  status: "idle" | "loading" | "ready" | "error";
  error: string | null;
  ctx: RunContext | null;
  run: AnyRun | null;
  /** Display order of board tile ids; shuffling only changes the view. Empty for deck runs. */
  order: number[];
  /** When the current level began (ms since epoch), for timed boss levels. */
  levelStartedAt: number;
  runStartedAt: number;
  /** Null when the browser won't give us storage (e.g. some private modes). */
  db: SaveDb | null;
  /** In-memory copy of what's stored. */
  save: SaveData;
  load(): Promise<void>;
  /** With a starter deck, starts a deck-mode run; without, the original board mode. */
  startRun(starterDeck?: StarterDeckId): void;
  continueRun(): void;
  /** Back to the home screen; an unfinished run stays saved. */
  goHome(): void;
  /** Board-mode actions. */
  act(action: RunAction): void;
  /** Deck-mode actions. */
  actDeck(action: DeckRunAction): void;
  shuffle(): void;
  updateSettings(patch: Partial<Settings>): void;
  exportSave(): SaveFile;
  importSave(text: string): Promise<ParseResult>;
  deleteAllData(): Promise<void>;

  /** This browser's leaderboard identity, once the player has picked a name. */
  player: PlayerIdentity | null;
  /** The daily run played in this browser most recently. */
  daily: DailyRecord | null;
  /** True while the run on screen is the daily run rather than the regular one. */
  playingDaily: boolean;
  dailySubmitting: boolean;
  dailyError: string | null;
  /** Returns an error message, or null on success. */
  registerPlayer(name: string): Promise<string | null>;
  renamePlayer(name: string): Promise<string | null>;
  /** Starts or resumes today's daily run. */
  startDaily(): Promise<void>;
  /** Sends a finished daily run the server hasn't accepted yet. */
  submitDaily(): Promise<void>;
}

const errorText = (e: unknown) =>
  e instanceof api.ApiError ? (api.API_ERROR_TEXT[e.code] ?? `Something went wrong (${e.code}).`) : api.API_ERROR_TEXT.network!;

const toSubmission = (r: api.DailyResult, rank: number | null, rankedCount: number): DailySubmission => ({
  levelsCleared: r.levelsCleared,
  totalScore: r.totalScore,
  won: r.won,
  ranked: r.ranked,
  rank,
  rankedCount,
});

const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0]!.toString(36);
const tileOrder = (run: AnyRun) => (isDeckRun(run) ? [] : run.level.board.tiles.map((t) => t.id));
const isOver = (run: AnyRun) => run.phase === "won" || run.phase === "lost";

/** Storage failures shouldn't stop the game; the run just won't survive a reload. */
const persist = (task: Promise<unknown> | null) => void task?.catch((e) => console.warn("Save failed:", e));

export const useGame = create<GameStore>((set, get) => {
  /** Records `run` in history and stats, and clears the active run. */
  function recordEnd(run: AnyRun, abandoned: boolean) {
    const { db, save, runStartedAt, ctx } = get();
    const record = recordFromRun(run, {
      startedAt: runStartedAt,
      endedAt: Date.now(),
      dictVersion: ctx!.dict.version,
      abandoned,
    });
    const stats = applyRunToStats(save.stats, record);
    set({ save: { ...save, activeRun: null, history: [...save.history, record], stats } });
    persist(db && finishRun(db, record, stats));
  }

  function saveActive(run: AnyRun) {
    const { db, save, runStartedAt, levelStartedAt, ctx } = get();
    const activeRun = {
      run,
      startedAt: runStartedAt,
      levelElapsedMs: Date.now() - levelStartedAt,
      dictVersion: ctx!.dict.version,
    };
    set({ save: { ...save, activeRun } });
    persist(db && putActiveRun(db, activeRun));
  }

  /** Stores the next run state, then saves it, or records it if the run just ended. */
  function commit(run: AnyRun, next: AnyRun, newBoard: boolean) {
    const { db, save } = get();
    set({
      run: next,
      ...(newBoard && { order: tileOrder(next) }),
      // A board reroll keeps the clock running; only a new level restarts it.
      ...(next.level !== run.level && next.phase === "level" && run.phase === "shop" && { levelStartedAt: Date.now() }),
    });

    const unlocked = newUnlocks(save.unlocks, next.relics, Date.now());
    if (unlocked.length > 0) {
      set({ save: { ...get().save, unlocks: [...save.unlocks, ...unlocked] } });
      persist(db && addUnlocks(db, unlocked));
    }

    if (isOver(next) && !isOver(run)) recordEnd(next, false);
    else if (!isOver(next)) saveActive(next);
  }

  return {
    status: "idle",
    error: null,
    ctx: null,
    run: null,
    order: [],
    levelStartedAt: 0,
    runStartedAt: 0,
    db: null,
    save: EMPTY_SAVE,
    player: null,
    daily: null,
    playingDaily: false,
    dailySubmitting: false,
    dailyError: null,

    async load() {
      if (get().status !== "idle") return;
      set({ status: "loading" });
      try {
        const [accept, common, targets, meta] = await Promise.all([
          fetch("/data/accept.txt").then((r) => r.text()),
          fetch("/data/common.txt").then((r) => r.text()),
          fetch("/data/targets.json").then((r) => r.json() as Promise<TargetEntry[]>),
          fetch("/data/meta.json").then((r) => r.json() as Promise<{ dictVersion: string }>),
        ]);
        const dict = createDictionary({
          accept: parseWordList(accept),
          common: parseWordList(common),
          version: meta.dictVersion,
        });
        let db: SaveDb | null = null;
        let save = EMPTY_SAVE;
        let stored: Awaited<ReturnType<typeof loadDaily>> = { daily: null, player: null };
        try {
          db = await openSaveDb();
          save = await loadSave(db);
          stored = await loadDaily(db);
        } catch (e) {
          console.warn("Local storage unavailable; progress won't be saved.", e);
        }
        set({ ctx: { dict, targets }, db, save, ...stored, status: "ready" });
        // A finished daily run that never reached the server (e.g. offline) is sent now.
        void get().submitDaily();
      } catch (e) {
        set({ status: "error", error: e instanceof Error ? e.message : String(e) });
      }
    },

    startRun(starterDeck) {
      const { ctx, save } = get();
      if (!ctx) return;
      // Starting over abandons a saved run; it still counts in history.
      if (save.activeRun) {
        set({ runStartedAt: save.activeRun.startedAt });
        recordEnd(save.activeRun.run, true);
      }
      // ?seed=abc replays a specific run, for testing and bug reports.
      const seed = new URLSearchParams(window.location.search).get("seed") ?? randomSeed();
      const run = starterDeck ? createDeckRun(ctx, seed, starterDeck) : createRun(ctx, seed);
      const now = Date.now();
      set({ run, order: tileOrder(run), levelStartedAt: now, runStartedAt: now, playingDaily: false });
      saveActive(run);
    },

    continueRun() {
      const active = get().save.activeRun;
      if (!active) return;
      set({
        playingDaily: false,
        run: active.run,
        order: tileOrder(active.run),
        runStartedAt: active.startedAt,
        levelStartedAt: Date.now() - active.levelElapsedMs,
      });
    },

    goHome() {
      set({ run: null, order: [], playingDaily: false });
    },

    act(action) {
      const { run, ctx } = get();
      if (!run || !ctx || isDeckRun(run)) return;
      const next = runReducer(run, action, ctx);
      if (next !== run) commit(run, next, next.level.board !== run.level.board);
    },

    actDeck(action) {
      const { run, ctx, playingDaily, daily, db } = get();
      if (!run || !ctx || !isDeckRun(run)) return;
      if (playingDaily && daily) {
        const next = deckRunReducer(run, action, ctx);
        if (next === run) return;
        // Only actions that changed something are kept; the server replays exactly these.
        const record: DailyRecord = { ...daily, run: next, actions: [...daily.actions, action] };
        set({ run: next, daily: record });
        persist(db && putDaily(db, record));
        if (isOver(next)) void get().submitDaily();
        return;
      }
      const next = deckRunReducer(run, action, ctx);
      if (next !== run) commit(run, next, false);
    },


    shuffle() {
      const order = get().order.slice();
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [order[i], order[j]] = [order[j]!, order[i]!];
      }
      set({ order });
    },

    updateSettings(patch) {
      const { db, save } = get();
      const settings = { ...save.settings, ...patch };
      set({ save: { ...save, settings } });
      persist(db && putSettings(db, settings));
    },

    exportSave() {
      return buildSaveFile(get().save, Date.now());
    },

    async importSave(text) {
      const result = parseSaveFile(text);
      if (!result.ok) return result;
      const { db } = get();
      if (db) await replaceSave(db, result.data);
      set({ save: result.data, run: null, order: [] });
      return result;
    },

    async deleteAllData() {
      const { db } = get();
      if (db) await Promise.all([replaceSave(db, EMPTY_SAVE), clearDaily(db)]);
      set({ save: EMPTY_SAVE, run: null, order: [], player: null, daily: null, playingDaily: false });
    },

    async registerPlayer(name) {
      try {
        const created = await api.createPlayer(name);
        const { db } = get();
        set({ player: created });
        persist(db && putPlayer(db, created));
        return null;
      } catch (e) {
        return errorText(e);
      }
    },

    async renamePlayer(name) {
      const { player, db } = get();
      if (!player) return api.API_ERROR_TEXT.unauthorized!;
      try {
        const res = await api.renamePlayer(player, name);
        const next = { ...player, name: res.name };
        set({ player: next });
        persist(db && putPlayer(db, next));
        return null;
      } catch (e) {
        return errorText(e);
      }
    },

    async startDaily() {
      const { ctx, player, db } = get();
      if (!ctx || !player) return;
      set({ dailyError: null });
      try {
        const res = await api.startDaily(player);
        if (res.rulesVersion !== RULES_VERSION) {
          set({ dailyError: "A new version of the game is out. Reload the page to play today's daily." });
          return;
        }
        const saved = get().daily;
        let record: DailyRecord =
          saved?.date === res.date && saved.seed === res.seed
            ? saved
            : { date: res.date, seed: res.seed, run: createDailyRun(ctx, res.seed), actions: [], startedAt: res.startedAt, submitted: null };
        if (res.result && !record.submitted) {
          if (!isOver(record.run)) {
            // Finished somewhere this browser doesn't have the run for.
            set({ dailyError: "You've already played today's daily." });
            return;
          }
          const status = await api.dailyStatus(player).catch(() => null);
          record = { ...record, submitted: toSubmission(res.result, status?.rank ?? null, status?.rankedCount ?? 0) };
        }
        set({ daily: record, run: record.run, order: [], playingDaily: true });
        persist(db && putDaily(db, record));
        if (isOver(record.run)) void get().submitDaily();
      } catch (e) {
        set({ dailyError: errorText(e) });
      }
    },

    async submitDaily() {
      const { daily, player, dailySubmitting } = get();
      if (!daily || !player || daily.submitted || dailySubmitting || !isOver(daily.run)) return;
      set({ dailySubmitting: true, dailyError: null });
      let submitted: DailySubmission | null = null;
      try {
        const res = await api.submitDaily(player, daily.date, daily.actions);
        submitted = toSubmission(res.result, res.rank, res.rankedCount);
      } catch (e) {
        const already =
          e instanceof api.ApiError && e.code === "already-finished" ? (e.body as { result?: api.DailyResult }).result : null;
        if (already) submitted = toSubmission(already, null, 0);
        else set({ dailyError: `${errorText(e)} Your result is saved and will be sent next time.` });
      }
      set({ dailySubmitting: false });
      const current = get().daily;
      if (!submitted || current?.date !== daily.date) return;
      const record = { ...current, submitted };
      set({ daily: record });
      const { db } = get();
      persist(db && putDaily(db, record));
    },
  };
});
