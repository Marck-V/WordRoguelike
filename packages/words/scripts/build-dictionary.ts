// Builds data/accept.txt (every word the game accepts) and data/common.txt
// (everyday words for target selection and weighting) from SCOWL tiers.
// SCOWL tiers are incremental: each size lists only words new at that size.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { DATA_DIR, dataPath } from "./paths";

const require = createRequire(import.meta.url);

const COMMON_TIERS = [10, 20, 35];
const ACCEPT_TIERS = [...COMMON_TIERS, 40, 50, 55, 60];
const VARIANTS = ["english", "american"];
const WORD_RE = /^[a-z]{2,16}$/;

function loadTiers(tiers: number[]): string[] {
  const words = new Set<string>();
  for (const tier of tiers) {
    for (const variant of VARIANTS) {
      const list: string[] = require(`wordlist-english/${variant}-words-${tier}.json`);
      for (const w of list) if (WORD_RE.test(w)) words.add(w);
    }
  }
  return [...words].sort();
}

const common = loadTiers(COMMON_TIERS);
const accept = loadTiers(ACCEPT_TIERS);

mkdirSync(DATA_DIR, { recursive: true });
writeFileSync(dataPath("common.txt"), common.join("\n") + "\n");
writeFileSync(dataPath("accept.txt"), accept.join("\n") + "\n");
console.log(`common: ${common.length} words, accept: ${accept.length} words`);
