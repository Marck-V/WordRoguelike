// Score pieces shared by every game mode: the breakdown types and the relic
// phase pipeline (baseTimes, then bonus, then mult, then multTimes, each phase
// in relic slot order).
import { BOSS_PARAMS, type BossId } from "./bosses";
import { getRelic, type WordContext } from "./relics";

export type ScoreStepKind = "base" | "baseTimes" | "bonus" | "mult" | "multTimes" | "multCap";

/** One line of a score breakdown. `source` is "tiles", "gold", "glass", "cursed", "hidden", "boss" or a relic id. */
export interface ScoreStep {
  source: string;
  kind: ScoreStepKind;
  value: number;
}

export interface ScoreBreakdown {
  base: number;
  bonus: number;
  multiplier: number;
  total: number;
  steps: ScoreStep[];
}

/** A score in progress, before relics and the boss cap. */
export interface Tally {
  base: number;
  bonus: number;
  mult: number;
  steps: ScoreStep[];
}

/**
 * Runs every relic's onWordScored hook against the tally, applies the boss
 * mult cap, and returns the final breakdown plus updated relic memory.
 */
export function finishScore(
  tally: Tally,
  relics: readonly string[],
  relicMemory: Readonly<Record<string, number>>,
  ctx: Omit<WordContext, "memory">,
  boss: BossId | null,
): { score: ScoreBreakdown; memory: Record<string, number> } {
  let { base, bonus, mult } = tally;
  const steps = tally.steps.slice();
  const memory = { ...relicMemory };

  const effects = relics.flatMap((id) => {
    const hook = getRelic(id).onWordScored;
    if (!hook) return [];
    const effect = hook({ ...ctx, memory: memory[id] ?? 0 });
    if (!effect) return [];
    if (effect.memory !== undefined) memory[id] = effect.memory;
    return [{ id, effect }];
  });

  for (const { id, effect } of effects) {
    if (effect.baseTimes) {
      base *= effect.baseTimes;
      steps.push({ source: id, kind: "baseTimes", value: effect.baseTimes });
    }
  }
  for (const { id, effect } of effects) {
    if (effect.bonus) {
      bonus += effect.bonus;
      steps.push({ source: id, kind: "bonus", value: effect.bonus });
    }
  }
  for (const { id, effect } of effects) {
    if (effect.mult) {
      mult += effect.mult;
      steps.push({ source: id, kind: "mult", value: effect.mult });
    }
  }
  for (const { id, effect } of effects) {
    if (effect.multTimes) {
      mult *= effect.multTimes;
      steps.push({ source: id, kind: "multTimes", value: effect.multTimes });
    }
  }
  const cap = ctx.mode === "deck" ? BOSS_PARAMS.deckMultCap : BOSS_PARAMS.multCap;
  if (boss === "mult-cap" && mult > cap) {
    mult = cap;
    steps.push({ source: "boss", kind: "multCap", value: cap });
  }

  return {
    score: { base, bonus, multiplier: mult, total: Math.round((base + bonus) * mult), steps },
    memory,
  };
}
