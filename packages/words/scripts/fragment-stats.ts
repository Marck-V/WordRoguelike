// Fragment productivity: how useful a fragment is for forming words.
//
// Each common word can be cut into 1-4 fragments of 2-4 letters in several
// ways. Counting every cut equally over-credits arbitrary chunks ("ng" beats
// "ing"), so instead this fits a unigram segmentation model with EM: a split's
// likelihood is the product of its fragments' probabilities, and each word
// spreads one unit of credit over its splits by likelihood. Credit then
// concentrates on chunks that recur naturally across many words.
import { DEFAULT_BOARD_CONFIG, legalSplits } from "@wr/engine";

export interface FragmentStat {
  /** Expected number of common words using this fragment, plus a bonus if it is a word itself. */
  productivity: number;
  isWord: boolean;
}

const EM_ITERATIONS = 6;
const WHOLE_WORD_BONUS = 5;

export function computeFragmentStats(common: readonly string[]): Map<string, FragmentStat> {
  const { minFragmentLength: min, maxFragmentLength: max, maxTilesPerWord } = DEFAULT_BOARD_CONFIG;
  const commonSet = new Set(common);

  const wordSplits: string[][][] = [];
  for (const word of common) {
    const splits: string[][] = [];
    for (let parts = 1; parts <= maxTilesPerWord; parts++) splits.push(...legalSplits(word, parts, min, max));
    if (splits.length > 0) wordSplits.push(splits);
  }

  // Start uniform over splits, then re-estimate.
  let counts = new Map<string, number>();
  for (const splits of wordSplits) {
    const share = 1 / splits.length;
    for (const split of splits) for (const f of split) counts.set(f, (counts.get(f) ?? 0) + share);
  }

  for (let iter = 0; iter < EM_ITERATIONS; iter++) {
    let total = 0;
    for (const c of counts.values()) total += c;
    const prob = (f: string) => (counts.get(f) ?? 0) / total;

    const next = new Map<string, number>();
    for (const splits of wordSplits) {
      const weights = splits.map((s) => s.reduce((p, f) => p * prob(f), 1));
      const z = weights.reduce((a, b) => a + b, 0);
      if (z === 0) continue;
      splits.forEach((split, i) => {
        const share = weights[i]! / z;
        for (const f of split) next.set(f, (next.get(f) ?? 0) + share);
      });
    }
    counts = next;
  }

  const stats = new Map<string, FragmentStat>();
  for (const [f, c] of counts) {
    const isWord = commonSet.has(f);
    stats.set(f, { productivity: c + (isWord ? WHOLE_WORD_BONUS : 0), isWord });
  }
  return stats;
}
