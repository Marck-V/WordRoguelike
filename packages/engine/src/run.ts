// A run: rounds of small, big and boss levels with rising targets. Clearing a
// level pays currency to spend in the shop; missing a target ends the run.
// Pure reducer, like the level, so a run can be saved or replayed from its
// seed and action log.
import type { Dictionary } from "./dictionary";
import { generateBoard } from "./board/generate";
import type { TargetEntry } from "./board/types";
import { bossForRound, getBoss, setupBoss } from "./bosses";
import { applyTileMods, NO_TILE_UPGRADES, type ConsumableId, type TileUpgrades } from "./items";
import { createLevel, DEFAULT_LEVEL_CONFIG, levelReducer, type LevelAction, type LevelState } from "./level";
import { getRelic } from "./relics";
import { createRng } from "./rng";
import { createShop, DEFAULT_SHOP_CONFIG, type ShopConfig, type ShopState } from "./shop";

export const LEVEL_KINDS = ["small", "big", "boss"] as const;
export type LevelKind = (typeof LEVEL_KINDS)[number];

export interface RunConfig {
  rounds: number;
  /** Target share of the board's best possible score, before round growth. */
  baseTargetShare: number;
  /** Added to the target share each round. */
  roundTargetGrowth: number;
  /** Added to the target share per level kind within a round. */
  kindTargetStep: Record<LevelKind, number>;
  /** Currency for clearing each kind of level. */
  clearReward: Record<LevelKind, number>;
  /** Currency per submission left unused. */
  rewardPerSubmissionLeft: number;
  /** Currency per full step of overkill, as a share of the target. */
  overkillStep: number;
  maxOverkillReward: number;
  shop: ShopConfig;
}

export const DEFAULT_RUN_CONFIG: RunConfig = {
  rounds: 8,
  baseTargetShare: 0.3,
  roundTargetGrowth: 0.07,
  kindTargetStep: { small: 0, big: 0.05, boss: 0.1 },
  clearReward: { small: 3, big: 4, boss: 5 },
  rewardPerSubmissionLeft: 1,
  overkillStep: 0.5,
  maxOverkillReward: 3,
  shop: DEFAULT_SHOP_CONFIG,
};

export interface Reward {
  clear: number;
  submissionsLeft: number;
  overkill: number;
  /** Coins from relic onLevelEnd hooks. */
  relics: number;
  total: number;
}

export interface LevelResult {
  round: number;
  kind: LevelKind;
  targetScore: number;
  score: number;
  wordsFound: number;
  /** Highest-scoring word of the level, if any was found. */
  bestWord: { word: string; score: number } | null;
  /** Null when the level was lost. */
  reward: Reward | null;
}

export type RunPhase = "level" | "cleared" | "shop" | "won" | "lost";

export interface RunState {
  seed: string;
  config: RunConfig;
  /** 0-based. */
  round: number;
  kindIndex: number;
  currency: number;
  phase: RunPhase;
  level: LevelState;
  /** Relic ids in slot order. */
  relics: string[];
  consumables: ConsumableId[];
  tileUpgrades: TileUpgrades;
  /** Present only during the shop phase. */
  shop: ShopState | null;
  history: LevelResult[];
}

export type RunAction =
  | { type: "level"; action: LevelAction }
  | { type: "use-consumable"; index: number }
  | { type: "continue" }
  | { type: "buy"; index: number }
  | { type: "sell-relic"; index: number }
  | { type: "reroll-shop" }
  | { type: "leave-shop" };

export interface RunContext {
  dict: Dictionary;
  targets: readonly TargetEntry[];
}

export const levelKind = (run: RunState): LevelKind => LEVEL_KINDS[run.kindIndex]!;

export function targetShare(config: RunConfig, round: number, kind: LevelKind): number {
  return config.baseTargetShare + config.roundTargetGrowth * round + config.kindTargetStep[kind];
}

/** Relics sell back for half their price, rounded down. */
export const sellPrice = (relicId: string) => Math.floor(getRelic(relicId).price / 2);

function buildBoard(ctx: RunContext, run: Pick<RunState, "seed" | "round" | "kindIndex" | "tileUpgrades">, rerolls: number) {
  const board = generateBoard(ctx.dict, ctx.targets, {
    seed: run.seed,
    round: run.round,
    level: run.kindIndex,
    rerollCount: rerolls,
  });
  return applyTileMods(board, run.tileUpgrades, createRng(run.seed, "mods", run.round, run.kindIndex, rerolls));
}

function startLevel(ctx: RunContext, run: Pick<RunState, "seed" | "config" | "round" | "kindIndex" | "tileUpgrades" | "relics">) {
  const kind = LEVEL_KINDS[run.kindIndex]!;
  const boss = kind === "boss" ? bossForRound(run.seed, run.round) : null;
  const share = targetShare(run.config, run.round, kind) * (boss ? getBoss(boss).targetFactor : 1);
  return createLevel(buildBoard(ctx, run, 0), { ...DEFAULT_LEVEL_CONFIG, targetShare: share }, run.relics.slice(), boss);
}

export function createRun(ctx: RunContext, seed: string, config: RunConfig = DEFAULT_RUN_CONFIG): RunState {
  const base = { seed, config, round: 0, kindIndex: 0, tileUpgrades: NO_TILE_UPGRADES, relics: [] as string[] };
  return {
    ...base,
    currency: 0,
    phase: "level",
    level: startLevel(ctx, base),
    consumables: [],
    shop: null,
    history: [],
  };
}

export function computeReward(config: RunConfig, kind: LevelKind, level: LevelState): Reward {
  const clear = config.clearReward[kind];
  const submissionsLeft = level.submissionsLeft * config.rewardPerSubmissionLeft;
  const overkillShare = (level.score - level.targetScore) / level.targetScore;
  const overkill = Math.min(config.maxOverkillReward, Math.floor(overkillShare / config.overkillStep));
  const relics = level.relics.reduce(
    (sum, id) => sum + (getRelic(id).onLevelEnd?.({ submissionsLeft: level.submissionsLeft }).coins ?? 0),
    0,
  );
  return { clear, submissionsLeft, overkill, relics, total: clear + submissionsLeft + overkill + relics };
}

const isFinalLevel = (run: RunState) =>
  run.round === run.config.rounds - 1 && run.kindIndex === LEVEL_KINDS.length - 1;

function finishLevelIfOver(run: RunState, level: LevelState): RunState {
  if (level.status === "playing") return { ...run, level };
  const kind = levelKind(run);
  const reward = level.status === "won" ? computeReward(run.config, kind, level) : null;
  const result: LevelResult = {
    round: run.round,
    kind,
    targetScore: level.targetScore,
    score: level.score,
    wordsFound: level.found.length,
    bestWord: levelBestWord(level),
    reward,
  };
  return {
    ...run,
    level,
    history: [...run.history, result],
    currency: run.currency + (reward?.total ?? 0),
    phase: reward ? "cleared" : "lost",
  };
}

function useConsumable(run: RunState, id: ConsumableId, ctx: RunContext): LevelState {
  const { level } = run;
  switch (id) {
    case "extra-submission":
      return { ...level, submissionsLeft: level.submissionsLeft + 1 };
    case "reveal": {
      const found = new Set(level.found.map((f) => f.word));
      const target = level.board.targets.find((t) => !found.has(t.word) && !level.revealed.includes(t.tileIds[0]!));
      return target ? { ...level, revealed: [...level.revealed, target.tileIds[0]!] } : level;
    }
    case "reroll-board": {
      const rerolls = level.rerolls + 1;
      const { board, hidden } = setupBoss(buildBoard(ctx, run, rerolls), level.boss);
      return { ...level, board, hidden, rerolls, selected: [], broken: [], revealed: [] };
    }
  }
}

export function runReducer(run: RunState, action: RunAction, ctx: RunContext): RunState {
  switch (action.type) {
    case "level":
      if (run.phase !== "level") return run;
      return finishLevelIfOver(run, levelReducer(run.level, action.action, ctx.dict));

    case "use-consumable": {
      const id = run.consumables[action.index];
      if (run.phase !== "level" || !id) return run;
      const consumables = run.consumables.filter((_, i) => i !== action.index);
      return { ...run, consumables, level: useConsumable(run, id, ctx) };
    }

    case "continue": {
      if (run.phase !== "cleared") return run;
      if (isFinalLevel(run)) return { ...run, phase: "won" };
      return { ...run, phase: "shop", shop: createShop(run.seed, run.round, run.kindIndex, 0, run.relics, run.config.shop) };
    }

    case "buy": {
      const offer = run.shop?.offers[action.index];
      if (run.phase !== "shop" || !run.shop || !offer || offer.price > run.currency) return run;
      const next = { ...run, currency: run.currency - offer.price };
      if (offer.kind === "relic") {
        if (run.relics.length >= run.config.shop.relicSlots) return run;
        next.relics = [...run.relics, offer.id];
      } else if (offer.kind === "consumable") {
        if (run.consumables.length >= run.config.shop.consumableSlots) return run;
        next.consumables = [...run.consumables, offer.id];
      } else {
        next.tileUpgrades = { ...run.tileUpgrades, [offer.id]: run.tileUpgrades[offer.id] + 1 };
      }
      next.shop = { ...run.shop, offers: run.shop.offers.map((o, i) => (i === action.index ? null : o)) };
      return next;
    }

    case "sell-relic": {
      const id = run.relics[action.index];
      if (run.phase !== "shop" || !id) return run;
      return { ...run, relics: run.relics.filter((_, i) => i !== action.index), currency: run.currency + sellPrice(id) };
    }

    case "reroll-shop": {
      if (run.phase !== "shop" || !run.shop || run.shop.rerollCost > run.currency) return run;
      return {
        ...run,
        currency: run.currency - run.shop.rerollCost,
        shop: createShop(run.seed, run.round, run.kindIndex, run.shop.rerolls + 1, run.relics, run.config.shop),
      };
    }

    case "leave-shop": {
      if (run.phase !== "shop") return run;
      const lastKind = run.kindIndex === LEVEL_KINDS.length - 1;
      const next = {
        ...run,
        round: lastKind ? run.round + 1 : run.round,
        kindIndex: lastKind ? 0 : run.kindIndex + 1,
        phase: "level" as const,
        shop: null,
      };
      return { ...next, level: startLevel(ctx, next) };
    }
  }
}

export interface RunSummary {
  totalScore: number;
  levelsCleared: number;
  /** 1-based round the run ended in. */
  roundReached: number;
  wordsFound: number;
  currencyEarned: number;
  bestWord: { word: string; score: number } | null;
}

function levelBestWord(level: LevelState): RunSummary["bestWord"] {
  const best = level.found.reduce<LevelState["found"][number] | null>(
    (top, f) => (!top || f.score.total > top.score.total ? f : top),
    null,
  );
  return best && { word: best.word, score: best.score.total };
}

/** Totals for the run so far, including a level still in progress (e.g. when abandoning). */
export function summarizeRun(run: RunState): RunSummary {
  const inProgress = run.phase === "level" ? run.level : null;
  const bestWord = [...run.history.map((r) => r.bestWord), inProgress && levelBestWord(inProgress)].reduce<
    RunSummary["bestWord"]
  >((top, w) => (w && (!top || w.score > top.score) ? w : top), null);
  return {
    bestWord,
    totalScore: run.history.reduce((sum, r) => sum + r.score, 0) + (inProgress?.score ?? 0),
    levelsCleared: run.history.filter((r) => r.reward).length,
    roundReached: run.round + 1,
    wordsFound: run.history.reduce((sum, r) => sum + r.wordsFound, 0) + (inProgress?.found.length ?? 0),
    currencyEarned: run.history.reduce((sum, r) => sum + (r.reward?.total ?? 0), 0),
  };
}
