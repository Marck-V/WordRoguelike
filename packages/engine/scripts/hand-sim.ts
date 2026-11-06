// Simulates the proposed deck/hand mode before it's built: deal hands from
// themed fragment decks and measure dead hands, scores, and how much better a
// player who uses discards does than one who plays at random (skill gap).
//
// Usage: npm run hand:sim -w @wr/engine -- [--levels 1000] [--hands 7,8,10] [--plays 4] [--discards 3] [--broad]
import { createRequire } from "node:module";
import { createDictionary, createRng, enumerateWords, type Dictionary, type Rng, type TargetEntry } from "../src";
import { loadData } from "../test/load-data";

// ---------- options ----------

const args = process.argv.slice(2);
const opt = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1]! : fallback;
};
const LEVELS = Number(opt("levels", "1000"));
const HAND_SIZES = opt("hands", "7,8,10").split(",").map(Number);
const PLAYS = Number(opt("plays", "4"));
const DISCARDS = Number(opt("discards", "3"));
/** Most tiles one discard can throw away. */
const DISCARD_SIZE = Number(opt("discard-size", "4"));
const WORDS_PER_DECK = Number(opt("deck-words", "10"));
const BROAD = args.includes("--broad");

// ---------- scoring under test ----------

// Scrabble letter values: tiles with rare letters are worth more but harder to use.
const LETTER_VALUE: Record<string, number> = {
  a: 1, b: 3, c: 3, d: 2, e: 1, f: 4, g: 2, h: 4, i: 1, j: 8, k: 5, l: 1, m: 3,
  n: 1, o: 1, p: 3, q: 10, r: 1, s: 1, t: 1, u: 1, v: 4, w: 4, x: 8, y: 4, z: 10,
};
/** Mult by tile count; longer chains are rarer in a hand, so they pay more. */
const TILE_MULT = [0, 1, 2, 3, 4];

const points = (frag: string) => [...frag].reduce((s, c) => s + (LETTER_VALUE[c] ?? 0), 0);
const wordScore = (hand: readonly string[], path: readonly number[]) =>
  path.reduce((s, i) => s + points(hand[i]!), 0) * TILE_MULT[path.length]!;

// ---------- decks ----------

type Theme = { name: string; build(rng: Rng): string[] };

const { dict: baseDict, targets } = loadData();
const dict = BROAD ? withBroadWords(baseDict) : baseDict;

/** Deck of the best splits of `WORDS_PER_DECK` random words matching `filter`. */
function wordDeck(filter: (t: TargetEntry) => boolean) {
  const pool = targets.filter(filter);
  return (rng: Rng) => rng.shuffle(pool).slice(0, WORDS_PER_DECK).flatMap((t) => t.splits[0]!);
}

/** Deck sampled from how often each fragment appears across all targets' best splits. */
function chunkDeck(rng: Rng): string[] {
  const freq = new Map<string, number>();
  for (const t of targets) for (const f of t.splits[0]!) freq.set(f, (freq.get(f) ?? 0) + 1);
  const entries = [...freq].sort((a, b) => b[1] - a[1]).slice(0, 300);
  const total = entries.reduce((s, [, n]) => s + n, 0);
  return Array.from({ length: WORDS_PER_DECK * 4 }, () => {
    let roll = rng.next() * total;
    for (const [f, n] of entries) if ((roll -= n) < 0) return f;
    return entries[0]![0];
  });
}

const THEMES: Theme[] = [
  { name: "balanced", build: wordDeck(() => true) },
  { name: "ing", build: wordDeck((t) => t.word.endsWith("ing")) },
  { name: "tion", build: wordDeck((t) => /(tion|sion)$/.test(t.word)) },
  { name: "prefix", build: wordDeck((t) => /^(re|con|pre|un|dis|in)/.test(t.word)) },
  { name: "chunks", build: chunkDeck },
];

// ---------- players ----------

interface Option {
  path: number[];
  score: number;
}

function options(hand: readonly string[], dict: Dictionary): Option[] {
  const out: Option[] = [];
  for (const paths of enumerateWords(hand, dict, 4).values()) {
    // A word can be spelled several ways; a player takes the best-scoring one.
    const best = paths.reduce((a, b) => (wordScore(hand, b) > wordScore(hand, a) ? b : a));
    out.push({ path: best, score: wordScore(hand, best) });
  }
  return out;
}

type Decision = { play: Option } | { discard: number[] } | { pass: true };

interface Bot {
  name: string;
  decide(hand: readonly string[], opts: Option[], discardsLeft: number, rng: Rng): Decision;
}

/** Plays any valid word at random and never discards. The floor for "no skill". */
const randomBot: Bot = {
  name: "random",
  decide: (_hand, opts, _d, rng) => (opts.length ? { play: rng.pick(opts) } : { pass: true }),
};

/** Always plays the best word in hand; never discards. */
const greedyBot: Bot = {
  name: "greedy",
  decide: (_hand, opts) => (opts.length ? { play: best(opts) } : { pass: true }),
};

/**
 * Plays the best word if it's a 3-4 tile word or discards are gone; otherwise
 * discards the tiles that appear in no good word and draws again.
 */
const discardBot: Bot = {
  name: "discarder",
  decide(hand, opts, discardsLeft) {
    const top = opts.length ? best(opts) : null;
    if (top && (top.path.length >= 3 || discardsLeft === 0)) return { play: top };
    if (discardsLeft === 0) return top ? { play: top } : { pass: true };
    // Keep tiles used by the better words; throw away the rest.
    const useful = new Map<number, number>();
    for (const o of opts) for (const i of o.path) useful.set(i, Math.max(useful.get(i) ?? 0, o.score));
    const ranked = hand.map((_, i) => i).sort((a, b) => (useful.get(a) ?? 0) - (useful.get(b) ?? 0));
    return { discard: ranked.slice(0, DISCARD_SIZE) };
  },
};

const best = (opts: Option[]) => opts.reduce((a, b) => (b.score > a.score ? b : a));

// ---------- one level ----------

interface LevelStats {
  score: number;
  openingDead: boolean;
  /** Turns where the hand had no word and no discard could help. */
  stuckTurns: number;
  wordsPerHand: number[];
  tileCounts: number[];
  discardsUsed: number;
}

function playLevel(deck: string[], handSize: number, bot: Bot, rng: Rng): LevelStats {
  const draw = rng.shuffle(deck);
  const hand: string[] = draw.splice(0, handSize);
  const stats: LevelStats = { score: 0, openingDead: false, stuckTurns: 0, wordsPerHand: [], tileCounts: [], discardsUsed: 0 };
  let plays = PLAYS;
  let discards = DISCARDS;
  let first = true;

  const refill = () => {
    while (hand.length < handSize && draw.length) hand.push(draw.shift()!);
  };
  const removeAt = (indices: number[]) => {
    for (const i of [...indices].sort((a, b) => b - a)) hand.splice(i, 1);
  };

  while (plays > 0 && hand.length > 0) {
    const opts = options(hand, dict);
    stats.wordsPerHand.push(opts.length);
    if (first) stats.openingDead = opts.length === 0;
    first = false;

    // With no word in hand, a discard is the only way forward; without one the play is lost.
    const decision: Decision =
      opts.length === 0
        ? discards > 0
          ? { discard: hand.map((_, i) => i).slice(0, DISCARD_SIZE) }
          : { pass: true }
        : bot.decide(hand, opts, discards, rng);

    if ("play" in decision) {
      stats.score += decision.play.score;
      stats.tileCounts.push(decision.play.path.length);
      removeAt(decision.play.path);
      plays--;
    } else if ("discard" in decision) {
      removeAt(decision.discard);
      discards--;
      stats.discardsUsed++;
    } else {
      // Pass: spend a play to throw away the whole hand.
      stats.stuckTurns++;
      hand.length = 0;
      plays--;
    }
    refill();
  }
  return stats;
}

// ---------- report ----------

const pct = (values: number[], p: number) => {
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? 0;
};
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);
const fmt = (n: number, d = 0) => n.toFixed(d);
const share = (n: number) => `${(n * 100).toFixed(1)}%`;

console.log(
  `levels per cell: ${LEVELS} · plays ${PLAYS} · discards ${DISCARDS} (up to ${DISCARD_SIZE} tiles) · ` +
    `deck ${WORDS_PER_DECK * 4} tiles · dictionary ${dict.accept.size} words${BROAD ? " (broad)" : ""}\n`,
);

const header = [
  "hand", "deck", "dead open", "stuck/lvl", "words/hand",
  "random p50", "greedy p50", "discard p50", "discard p10–p90", "skill gap", "3–4 tile plays",
];
console.log(header.join(" | "));
console.log(header.map(() => "---").join(" | "));

const start = performance.now();
for (const handSize of HAND_SIZES) {
  for (const theme of THEMES) {
    const results = new Map<string, LevelStats[]>();
    for (const bot of [randomBot, greedyBot, discardBot]) {
      const runs: LevelStats[] = [];
      for (let i = 0; i < LEVELS; i++) {
        // Same deck and shuffle for every bot, so differences come from decisions only.
        const deck = theme.build(createRng("deck", theme.name, i));
        runs.push(playLevel(deck, handSize, bot, createRng("level", theme.name, handSize, i)));
      }
      results.set(bot.name, runs);
    }
    const r = results.get("random")!;
    const g = results.get("greedy")!;
    const d = results.get("discarder")!;
    const p50 = (s: LevelStats[]) => pct(s.map((x) => x.score), 50);
    const longPlays = d.flatMap((x) => x.tileCounts);
    console.log(
      [
        handSize,
        theme.name,
        share(mean(d.map((x) => (x.openingDead ? 1 : 0)))),
        fmt(mean(d.map((x) => x.stuckTurns)), 2),
        fmt(mean(d.flatMap((x) => x.wordsPerHand)), 1),
        p50(r),
        p50(g),
        p50(d),
        `${pct(d.map((x) => x.score), 10)}–${pct(d.map((x) => x.score), 90)}`,
        `×${fmt(p50(d) / Math.max(1, p50(r)), 2)}`,
        share(mean(longPlays.map((n) => (n >= 3 ? 1 : 0)))),
      ].join(" | "),
    );
  }
}
console.log(`\n${((performance.now() - start) / 1000).toFixed(1)}s`);

// ---------- broad dictionary (SCOWL tier 70) ----------

function withBroadWords(base: Dictionary): Dictionary {
  const require = createRequire(import.meta.url);
  const extra: string[] = [];
  for (const variant of ["english", "american"]) {
    const list: string[] = require(`wordlist-english/${variant}-words-70.json`);
    for (const w of list) if (/^[a-z]{2,16}$/.test(w)) extra.push(w);
  }
  return createDictionary({
    accept: [...new Set([...base.accept, ...extra])],
    common: [...base.common],
    version: `${base.version}+70`,
  });
}
