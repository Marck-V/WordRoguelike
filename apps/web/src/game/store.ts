"use client";

import { create } from "zustand";
import {
  createDictionary,
  createRun,
  parseWordList,
  runReducer,
  type RunAction,
  type RunContext,
  type RunState,
  type TargetEntry,
} from "@wr/engine";

interface GameStore {
  status: "idle" | "loading" | "ready" | "error";
  error: string | null;
  ctx: RunContext | null;
  run: RunState | null;
  /** Display order of tile ids; shuffling only changes the view. */
  order: number[];
  load(): Promise<void>;
  startRun(): void;
  quitRun(): void;
  act(action: RunAction): void;
  shuffle(): void;
}

const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0]!.toString(36);
const tileOrder = (run: RunState) => run.level.board.tiles.map((t) => t.id);

export const useGame = create<GameStore>((set, get) => ({
  status: "idle",
  error: null,
  ctx: null,
  run: null,
  order: [],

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
      set({ ctx: { dict, targets }, status: "ready" });
    } catch (e) {
      set({ status: "error", error: e instanceof Error ? e.message : String(e) });
    }
  },

  startRun() {
    const { ctx } = get();
    if (!ctx) return;
    const run = createRun(ctx, randomSeed());
    set({ run, order: tileOrder(run) });
  },

  quitRun() {
    set({ run: null, order: [] });
  },

  act(action) {
    const { run, ctx } = get();
    if (!run || !ctx) return;
    const next = runReducer(run, action, ctx);
    set(next.level.board === run.level.board ? { run: next } : { run: next, order: tileOrder(next) });
  },

  shuffle() {
    const order = get().order.slice();
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
    set({ order });
  },
}));
