// Builds data/targets.json: every eligible target word with its top candidate
// 4-fragment splits, best first, plus data/meta.json with the content hash.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { englishDataset, englishRecommendedTransformers, RegExpMatcher } from "obscenity";
import { DEFAULT_BOARD_CONFIG, legalSplits, type TargetEntry } from "@wr/engine";
import { computeFragmentStats } from "./fragment-stats";
import { dataPath, readWords } from "./paths";

const require = createRequire(import.meta.url);

const MIN_SPLITS = 3;
const KEEP_SPLITS = 8;
/** Penalty per fragment shared with an already-kept split, to keep candidates varied. */
const OVERLAP_PENALTY = 0.75;
/** Extra weight on a split's weakest fragment, so one junk chunk can't ride on three good ones. */
const WEAKEST_WEIGHT = 2;

const { fragmentsPerTarget: parts, minFragmentLength: min, maxFragmentLength: max } = DEFAULT_BOARD_CONFIG;

const common = readWords("common.txt");
const commonSet = new Set(common);
// Never a hidden target: the hand-kept blocklist, the LDNOOBW English list
// (naughty-words), and anything obscenity's matcher flags, which catches
// inflections like "ejaculating" that an exact list misses.
const blocklist = new Set([
  ...readWords("blocklist.txt").filter((w) => !w.startsWith("#")),
  ...(require("naughty-words/en.json") as string[]).map((w) => w.toLowerCase()),
]);
const built = englishDataset.build();
const profanity = new RegExpMatcher({
  ...built,
  // Innocent words the matcher would otherwise flag.
  whitelistedTerms: [...(built.whitelistedTerms ?? []), "analgesic"],
  ...englishRecommendedTransformers,
});
const isBlocked = (word: string) => blocklist.has(word) || profanity.hasMatch(word);
const stats = computeFragmentStats(common);

// log(1 + p) gives diminishing returns, so hubs like "er" or "in" don't dominate.
const fragmentValue = (f: string) => Math.log1p(stats.get(f)?.productivity ?? 0);

/** Plurals and simple -s forms make dull targets when the base word exists. */
function isPluralForm(word: string): boolean {
  if (!word.endsWith("s")) return false;
  if (commonSet.has(word.slice(0, -1))) return true;
  if (word.endsWith("es") && commonSet.has(word.slice(0, -2))) return true;
  if (word.endsWith("ies") && commonSet.has(word.slice(0, -3) + "y")) return true;
  return false;
}

function splitScore(split: string[]): number {
  const values = split.map(fragmentValue);
  return values.reduce((a, b) => a + b, 0) + WEAKEST_WEIGHT * Math.min(...values);
}

function pickVariedSplits(splits: string[][]): string[][] {
  const scored = splits.map((s) => ({ split: s, score: splitScore(s) }));
  const kept: string[][] = [];
  while (kept.length < KEEP_SPLITS && scored.length > 0) {
    let bestIndex = 0;
    let bestScore = -Infinity;
    scored.forEach(({ split, score }, i) => {
      const overlap = Math.max(0, ...kept.map((k) => split.filter((f) => k.includes(f)).length));
      const adjusted = score - OVERLAP_PENALTY * overlap;
      if (adjusted > bestScore) {
        bestScore = adjusted;
        bestIndex = i;
      }
    });
    kept.push(scored.splice(bestIndex, 1)[0]!.split);
  }
  return kept;
}

const targets: TargetEntry[] = [];
for (const word of common) {
  if (word.length < parts * min || word.length > parts * max) continue;
  if (isBlocked(word) || isPluralForm(word)) continue;
  // A split that repeats a fragment would put duplicate tiles on the board.
  const splits = legalSplits(word, parts, min, max).filter((s) => new Set(s).size === s.length);
  if (splits.length < MIN_SPLITS) continue;
  targets.push({ word, splits: pickVariedSplits(splits) });
}

const targetsJson = JSON.stringify(targets);
writeFileSync(dataPath("targets.json"), targetsJson + "\n");

const hash = createHash("sha256");
for (const name of ["accept.txt", "common.txt"]) hash.update(readFileSync(dataPath(name)));
hash.update(targetsJson);
const dictVersion = hash.digest("hex").slice(0, 12);
writeFileSync(dataPath("meta.json"), JSON.stringify({ dictVersion, targets: targets.length }, null, 2) + "\n");

console.log(`targets: ${targets.length}, dictVersion: ${dictVersion}`);
