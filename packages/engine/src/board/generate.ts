import type { Dictionary } from "../dictionary";
import { createRng, type Rng } from "../rng";
import { DEFAULT_BOARD_CONFIG, type BoardConfig } from "./config";
import { enumerateWords, type WordPaths } from "./enumerate";
import { evaluateBoard, type Evaluation } from "./objective";
import type { Board, BoardWord, TargetEntry } from "./types";

export interface GenerateOptions {
  seed: string;
  round?: number;
  level?: number;
  rerollCount?: number;
  config?: Partial<BoardConfig>;
}

interface Candidate {
  picks: TargetEntry[];
  choice: number[];
  fragments: string[];
  found: WordPaths;
  evaluation: Evaluation;
}

/**
 * Picks target words, then hill-climbs over each word's candidate splits to
 * maximize cross-word combinations. If the hard constraints still fail, the
 * worst target is swapped for a new one and the climb repeats.
 */
export function generateBoard(dict: Dictionary, pool: readonly TargetEntry[], options: GenerateOptions): Board {
  const config = { ...DEFAULT_BOARD_CONFIG, ...options.config };
  const rng = createRng(options.seed, options.round ?? 0, options.level ?? 0, options.rerollCount ?? 0);
  if (pool.length < config.targetCount) throw new Error("target pool too small");

  const build = (picks: TargetEntry[], choice: number[]): Candidate => {
    const fragments = picks.flatMap((p, i) => p.splits[choice[i]!]!);
    const found = enumerateWords(fragments, dict, config.maxTilesPerWord);
    const evaluation = evaluateBoard(fragments, picks.map((p) => p.word), found, dict, config);
    return { picks, choice, fragments, found, evaluation };
  };

  const picks = pickDistinct(rng, pool, config.targetCount, new Set());
  let current = build(picks, picks.map(() => 0));
  let best = current;
  let attempts = 1;

  for (;;) {
    for (let step = 0; step < config.climbIterations; step++) {
      const i = rng.int(config.targetCount);
      const splitCount = current.picks[i]!.splits.length;
      if (splitCount < 2) continue;
      let j = rng.int(splitCount - 1);
      if (j >= current.choice[i]!) j++;
      const choice = current.choice.slice();
      choice[i] = j;
      const trial = build(current.picks, choice);
      if (trial.evaluation.score > current.evaluation.score) current = trial;
    }

    if (isBetter(current.evaluation, best.evaluation)) best = current;
    if (current.evaluation.valid || attempts >= config.maxAttempts) break;

    const problems = current.evaluation.targetProblems;
    const worst = problems.indexOf(Math.max(...problems));
    const nextPicks = current.picks.slice();
    nextPicks[worst] = pickDistinct(rng, pool, 1, new Set(current.picks.map((p) => p.word)))[0]!;
    const choice = current.choice.slice();
    choice[worst] = 0;
    current = build(nextPicks, choice);
    attempts++;
  }

  return finalize(best, rng, dict, attempts);
}

function isBetter(a: Evaluation, b: Evaluation): boolean {
  if (a.valid !== b.valid) return a.valid;
  return a.score > b.score;
}

function pickDistinct(rng: Rng, pool: readonly TargetEntry[], count: number, exclude: Set<string>): TargetEntry[] {
  const out: TargetEntry[] = [];
  const taken = new Set(exclude);
  while (out.length < count) {
    const entry = rng.pick(pool);
    if (taken.has(entry.word)) continue;
    taken.add(entry.word);
    out.push(entry);
  }
  return out;
}

/** Shuffles tiles into their final positions and remaps every path to the new ids. */
function finalize(candidate: Candidate, rng: Rng, dict: Dictionary, attempts: number): Board {
  const { fragments, found, picks, evaluation } = candidate;
  const order = rng.shuffle(fragments.map((_, i) => i));
  const newId = new Array<number>(fragments.length);
  order.forEach((oldIndex, id) => (newId[oldIndex] = id));
  const remap = (path: number[]) => path.map((t) => newId[t]!);

  const perTarget = fragments.length / picks.length;
  const targetWords = new Set(picks.map((p) => p.word));
  const words: BoardWord[] = [...found.keys()].sort().map((word) => ({
    word,
    paths: found.get(word)!.map(remap),
    common: dict.common.has(word),
    isTarget: targetWords.has(word),
  }));

  return {
    tiles: order.map((oldIndex, id) => ({ id, text: fragments[oldIndex]! })),
    targets: picks.map((p, i) => ({
      word: p.word,
      tileIds: remap(Array.from({ length: perTarget }, (_, k) => i * perTarget + k)),
    })),
    words,
    stats: evaluation.stats,
    valid: evaluation.valid,
    attempts,
    dictVersion: dict.version,
  };
}
