import type { Dictionary } from "../dictionary";
import type { BoardConfig } from "./config";
import type { WordPaths } from "./enumerate";
import type { BoardStats } from "./types";

export interface Evaluation {
  score: number;
  valid: boolean;
  failures: string[];
  stats: BoardStats;
  /** Per target: how many of its tiles are dead or duplicated. Used to pick which target to swap. */
  targetProblems: number[];
}

/**
 * Scores a candidate board. `fragments` is in pre-shuffle layout, so tile i
 * belongs to target floor(i / fragmentsPerTarget).
 *
 * Hard constraint violations also subtract from the score, so the hill climb
 * is pulled toward valid boards rather than only judged against them.
 */
export function evaluateBoard(
  fragments: readonly string[],
  targetWords: readonly string[],
  found: WordPaths,
  dict: Dictionary,
  config: BoardConfig,
): Evaluation {
  const targetOf = (tile: number) => Math.floor(tile / config.fragmentsPerTarget);
  const targets = new Set(targetWords);
  const usage = new Array<number>(fragments.length).fill(0);
  let extraWords = 0;
  let weightedExtraWords = 0;
  let crossWords = 0;
  let weightedCross = 0;

  for (const [word, paths] of found) {
    if (targets.has(word)) continue;
    const weight = dict.common.has(word) ? 1 : config.obscureWeight;
    extraWords++;
    weightedExtraWords += weight;

    const tilesInWord = new Set<number>();
    let crosses = false;
    for (const path of paths) {
      for (const t of path) tilesInWord.add(t);
      if (path.some((t) => targetOf(t) !== targetOf(path[0]!))) crosses = true;
    }
    for (const t of tilesInWord) usage[t]!++;
    if (crosses) {
      crossWords++;
      weightedCross += weight;
    }
  }

  const targetProblems = new Array<number>(targetWords.length).fill(0);
  let deadTiles = 0;
  usage.forEach((count, t) => {
    if (count === 0) {
      deadTiles++;
      targetProblems[targetOf(t)]!++;
    }
  });

  const seen = new Map<string, number>();
  let duplicateFragments = 0;
  fragments.forEach((f, t) => {
    const first = seen.get(f);
    if (first === undefined) seen.set(f, t);
    else {
      duplicateFragments++;
      targetProblems[targetOf(t)]!++;
    }
  });

  const maxUsage = Math.max(...usage);
  const maxHubShare = extraWords > 0 ? maxUsage / extraWords : 0;
  const hubApplies = extraWords >= config.hubMinWords;

  const failures: string[] = [];
  if (duplicateFragments > 0) failures.push("duplicate-fragments");
  if (deadTiles > config.maxDeadTiles) failures.push("dead-tiles");
  if (hubApplies && maxHubShare > config.hubMaxShare) failures.push("hub-tile");

  const [bandMin, bandMax] = config.extraWordBand;
  const bandScore =
    weightedExtraWords <= bandMax ? weightedExtraWords : bandMax - (weightedExtraWords - bandMax) * 0.5;
  const shortfall = Math.max(0, bandMin - weightedExtraWords);
  const spreadTiles = usage.filter((c) => c >= 2).length;
  const hubExcess = hubApplies ? Math.max(0, maxHubShare - config.hubMaxShare) : 0;

  const score =
    bandScore -
    shortfall +
    config.crossWeight * weightedCross +
    config.spreadWeight * spreadTiles -
    5 * Math.max(0, deadTiles - config.maxDeadTiles) -
    10 * duplicateFragments -
    50 * hubExcess;

  return {
    score,
    valid: failures.length === 0,
    failures,
    stats: { extraWords, weightedExtraWords, crossWords, deadTiles, duplicateFragments, maxHubShare },
    targetProblems,
  };
}
