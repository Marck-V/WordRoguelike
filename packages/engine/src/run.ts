// A run: rounds of small, big and boss levels with rising targets. Clearing a
// level pays currency; missing a target ends the run. Pure reducer, like the
// level, so a run can be saved or replayed from its seed and action log.
import type { Dictionary } from "./dictionary";
import { generateBoard } from "./board/generate";
import type { TargetEntry } from "./board/types";
import { createLevel, DEFAULT_LEVEL_CONFIG, levelReducer, type LevelAction, type LevelState } from "./level";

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
};

export interface Reward {
  clear: number;
  submissionsLeft: number;
  overkill: number;
  total: number;
}

export interface LevelResult {
  round: number;
  kind: LevelKind;
  targetScore: number;
  score: number;
  wordsFound: number;
  /** Null when the level was lost. */
  reward: Reward | null;
}

export type RunPhase = "level" | "cleared" | "won" | "lost";

export interface RunState {
  seed: string;
  config: RunConfig;
  /** 0-based. */
  round: number;
  kindIndex: number;
  currency: number;
  phase: RunPhase;
  level: LevelState;
  history: LevelResult[];
}

export type RunAction = { type: "level"; action: LevelAction } | { type: "continue" };

export interface RunContext {
  dict: Dictionary;
  targets: readonly TargetEntry[];
}

export const levelKind = (run: RunState): LevelKind => LEVEL_KINDS[run.kindIndex]!;

export function targetShare(config: RunConfig, round: number, kind: LevelKind): number {
  return config.baseTargetShare + config.roundTargetGrowth * round + config.kindTargetStep[kind];
}

function startLevel(ctx: RunContext, seed: string, config: RunConfig, round: number, kindIndex: number): LevelState {
  const kind = LEVEL_KINDS[kindIndex]!;
  const board = generateBoard(ctx.dict, ctx.targets, { seed, round, level: kindIndex });
  return createLevel(board, { ...DEFAULT_LEVEL_CONFIG, targetShare: targetShare(config, round, kind) });
}

export function createRun(ctx: RunContext, seed: string, config: RunConfig = DEFAULT_RUN_CONFIG): RunState {
  return {
    seed,
    config,
    round: 0,
    kindIndex: 0,
    currency: 0,
    phase: "level",
    level: startLevel(ctx, seed, config, 0, 0),
    history: [],
  };
}

export function computeReward(config: RunConfig, kind: LevelKind, level: LevelState): Reward {
  const clear = config.clearReward[kind];
  const submissionsLeft = level.submissionsLeft * config.rewardPerSubmissionLeft;
  const overkillShare = (level.score - level.targetScore) / level.targetScore;
  const overkill = Math.min(config.maxOverkillReward, Math.floor(overkillShare / config.overkillStep));
  return { clear, submissionsLeft, overkill, total: clear + submissionsLeft + overkill };
}

const isFinalLevel = (run: RunState) =>
  run.round === run.config.rounds - 1 && run.kindIndex === LEVEL_KINDS.length - 1;

export function runReducer(run: RunState, action: RunAction, ctx: RunContext): RunState {
  switch (action.type) {
    case "level": {
      if (run.phase !== "level") return run;
      const level = levelReducer(run.level, action.action, ctx.dict);
      if (level.status === "playing") return { ...run, level };

      const kind = levelKind(run);
      const reward = level.status === "won" ? computeReward(run.config, kind, level) : null;
      const result: LevelResult = {
        round: run.round,
        kind,
        targetScore: level.targetScore,
        score: level.score,
        wordsFound: level.found.length,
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
    case "continue": {
      if (run.phase !== "cleared") return run;
      if (isFinalLevel(run)) return { ...run, phase: "won" };
      const lastKind = run.kindIndex === LEVEL_KINDS.length - 1;
      const round = lastKind ? run.round + 1 : run.round;
      const kindIndex = lastKind ? 0 : run.kindIndex + 1;
      return {
        ...run,
        round,
        kindIndex,
        phase: "level",
        level: startLevel(ctx, run.seed, run.config, round, kindIndex),
      };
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
}

export function summarizeRun(run: RunState): RunSummary {
  return {
    totalScore: run.history.reduce((sum, r) => sum + r.score, 0),
    levelsCleared: run.history.filter((r) => r.reward).length,
    roundReached: run.round + 1,
    wordsFound: run.history.reduce((sum, r) => sum + r.wordsFound, 0),
    currencyEarned: run.history.reduce((sum, r) => sum + (r.reward?.total ?? 0), 0),
  };
}
