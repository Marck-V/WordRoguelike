// How strong is deck thinning, and what should it cost?
//
//   curve: take each starter deck, cut tiles a few at a time (cutting the least
//          useful tile first, versus cutting at random), and measure how a
//          careful player's level score changes with deck size.
//   runs:  play whole runs (levels, coins, shop) with a bot under different
//          removal rules, and compare how far each rule lets runs get.
//
// Usage: npm run thin:sim -w @wr/engine -- [--mode curve|runs|both]
//          curve: [--decks 12] [--levels 60] [--min 20] [--step 4]
//          runs:  [--runs 200] [--floor 24] [--workers N]
//          both:  [--samples 120]
//
// "runs" spreads its work over worker threads (default: one per CPU core but
// one); every run is seeded by its rule and index, so results don't depend on
// how many workers there are. --workers 1 runs everything in this thread.
import { availableParallelism } from "node:os";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import {
  DEFAULT_DECK_RUN,
  deckRemoveCost,
  deckSellPrice,
  getRelic,
  LANDLORD_BASE_DECK,
  LEVEL_KINDS,
  removeBlocked,
  createDeckRun,
  createHandLevel,
  createRng,
  buildStarterDeck,
  deckRunReducer,
  STARTER_DECKS,
  type DeckRunContext,
  type DeckRunState,
  type Tile,
  type TileSpec,
} from "../src";
import { loadData } from "../test/load-data";
import { mean, median, percentile, playLevel, playRunLevel, tilesToCut, tileUsefulness, type ThinStrategy } from "./sim-bot";

const args = process.argv.slice(2);
const opt = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1]! : fallback;
};
const MODE = opt("mode", "both");
const SAMPLES = Number(opt("samples", "120"));
const HAND_SIZE = 8;

const ctx: DeckRunContext = loadData();
const { dict } = ctx;

const pad = (s: string | number, n: number) => String(s).padEnd(n);
const fmt = (n: number, d = 0) => n.toFixed(d);
const pct = (n: number) => `${(n * 100).toFixed(0)}%`;
const table = (rows: (string | number)[][]) => {
  const widths = rows[0]!.map((_, c) => Math.max(...rows.map((r) => String(r[c]).length)));
  rows.forEach((r, i) => {
    console.log(r.map((cell, c) => pad(cell, widths[c]!)).join("  "));
    if (i === 0) console.log(widths.map((w) => "-".repeat(w)).join("  "));
  });
};

// ---------- part 1: score vs deck size ----------

function runCurve() {
  const decksPer = Number(opt("decks", "12"));
  const levels = Number(opt("levels", "60"));
  const min = Number(opt("min", "20"));
  const step = Number(opt("step", "4"));
  const sizes: number[] = [];
  for (let s = 40; s >= min; s -= step) sizes.push(s);
  const strategies: ThinStrategy[] = ["smart", "random"];

  console.log(
    `PART 1: score vs deck size. ${STARTER_DECKS.length} starter decks x ${decksPer} seeds x ${levels} levels per size, ` +
      `hand ${HAND_SIZE}, 4 plays, 3 discards, no relics. Cuts remove ${step} tiles at a time.\n`,
  );

  // strategy -> size -> scores, plus per-starter medians for the "smart" strategy
  const scores = new Map<string, number[]>();
  const stuck = new Map<string, number>();
  const perStarter = new Map<string, number[]>();
  const key = (strategy: string, size: number) => `${strategy}|${size}`;
  const start = performance.now();

  for (const starter of STARTER_DECKS) {
    for (let d = 0; d < decksPer; d++) {
      const base = buildStarterDeck(starter.id, ctx.targets, createRng("curve", starter.id, d));
      for (const strategy of strategies) {
        const rng = createRng("curve-cut", starter.id, d, strategy);
        let deck: Tile[] = base;
        for (const size of sizes) {
          if (deck.length > size) {
            const cut = tilesToCut(deck, deck.length - size, strategy, dict, { handSize: HAND_SIZE, samples: SAMPLES, rng });
            deck = deck.filter((t) => !cut.has(t.id));
          }
          const k = key(strategy, size);
          for (let l = 0; l < levels; l++) {
            const level = createHandLevel({
              deck,
              targetScore: 1e9,
              relics: [],
              boss: null,
              rng: createRng("curve-level", starter.id, d, size, l),
            });
            const r = playLevel(level, dict);
            (scores.get(k) ?? scores.set(k, []).get(k)!).push(r.level.score);
            if (r.stuck) stuck.set(k, (stuck.get(k) ?? 0) + 1);
            if (strategy === "smart") {
              const sk = `${starter.id}|${size}`;
              (perStarter.get(sk) ?? perStarter.set(sk, []).get(sk)!).push(r.level.score);
            }
          }
        }
      }
    }
  }

  const base = median(scores.get(key("smart", 40))!);
  const baseRandom = median(scores.get(key("random", 40))!);
  const rows: (string | number)[][] = [["deck size", "smart p50", "vs 40", "per cut", "smart p10-p90", "random p50", "vs 40", "stuck/lvl"]];
  let prev = base;
  for (const size of sizes) {
    const s = scores.get(key("smart", size))!;
    const r = scores.get(key("random", size))!;
    const m = median(s);
    rows.push([
      size,
      m,
      `x${fmt(m / base, 2)}`,
      size === 40 ? "" : `${(m - prev) / step >= 0 ? "+" : ""}${fmt((m - prev) / step, 1)}`,
      `${percentile(s, 10)}-${percentile(s, 90)}`,
      median(r),
      `x${fmt(median(r) / baseRandom, 2)}`,
      fmt((stuck.get(key("smart", size)) ?? 0) / s.length, 3),
    ]);
    prev = m;
  }
  table(rows);

  const smallest = sizes[sizes.length - 1]!;
  console.log(`\nSmart cutting by starter deck (median level score at 40 vs ${smallest} tiles):`);
  table([
    ["starter deck", "at 40", `at ${smallest}`, "gain"],
    ...STARTER_DECKS.map((d) => {
      const a = median(perStarter.get(`${d.id}|40`)!);
      const b = median(perStarter.get(`${d.id}|${smallest}`)!);
      return [d.name, a, b, `x${fmt(b / a, 2)}`];
    }),
  ]);
  console.log(`\n${((performance.now() - start) / 1000).toFixed(0)}s\n`);
}

// ---------- part 2: full runs under removal policies ----------

const LAST_ROUND = DEFAULT_DECK_RUN.rounds;

const COIN_RELICS = new Set(["piggy-bank", "landlord", "scrap-dealer", "insurance-policy", "gold-standard", "loan-shark", "thrift"]);

interface Policy {
  name: string;
  floor: number;
  /** Free cuts granted when entering a shop. */
  free?: (run: DeckRunState) => number;
  /** Coin price of the next paid cut, given how many were already bought this run. */
  price?: (paidSoFar: number) => number;
  /** A pack can be traded for a cut when none of its tiles is worth taking. */
  packCut?: boolean;
  /**
   * Cut with the game's own shop action, at the game's prices (which rise with
   * every cut this run). The bot only cuts tiles well below its deck's median.
   */
  game?: boolean;
}

interface Tally {
  removals: number;
  paid: number;
  spend: number;
  stuck: boolean;
  /** Every relic bought this run, in order. */
  relicsBought: string[];
  /** Coins relics paid out: level rewards, shop arrival, buying (Loan Shark) and cut refunds. Loan Shark's costs count against it. */
  relicCoins: number;
}

interface Outcome {
  levelsCleared: number;
  roundReached: number;
  won: boolean;
  finalDeck: number;
  tally: Tally;
}

const act = (run: DeckRunState, action: Parameters<typeof deckRunReducer>[1]) => deckRunReducer(run, action, ctx);

/** The deck with `cut` removed. */
const without = (run: DeckRunState, cut: ReadonlySet<number>): DeckRunState => ({
  ...run,
  deck: run.deck.filter((t) => !cut.has(t.id)),
});

const medianOf = (values: Iterable<number>) => median([...values]);

/** Levels still to play after this shop, counting the next one. */
const levelsLeft = (run: DeckRunState) =>
  run.config.rounds * LEVEL_KINDS.length - (run.round * LEVEL_KINDS.length + run.kindIndex + 1);

/** Scoring relics are priced to be worth a bit more than they cost. */
const SCORING_RELIC_WORTH = 1.5;
/** Tiles a shop visit adds when the bot is growing its deck for Landlord (single tiles plus a pack). */
const GROWTH_PER_SHOP = 1.5;
/** Roughly how many shop visits pass between offers of one particular upgrade (glass or gold). */
const BUILD_TILE_EVERY = 4;

/**
 * Tiles the bot takes even when they're below its deck's median, because a
 * held relic pays for them: any tile with Landlord (rent per tile), glass with
 * Insurance Policy, gold with Gold Standard.
 */
function relicWantsTile(run: DeckRunState, tile: Tile): boolean {
  if (run.relics.includes("landlord")) return true;
  if (tile.mod === "glass" && run.relics.includes("insurance-policy")) return true;
  if (tile.mod === "gold" && run.relics.includes("gold-standard")) return true;
  return false;
}

/**
 * What a relic is worth to the bot, in coins, over the rest of the run. Scoring
 * relics are taken at a markup on their price (price is a fair proxy for
 * strength); coin relics at the coins they should earn from here on.
 */
function relicWorth(run: DeckRunState, id: string, policy: Policy): number {
  const relic = getRelic(id);
  const left = levelsLeft(run);
  const count = (mod: Tile["mod"]) => run.deck.filter((t) => t.mod === mod).length;
  // Roughly the share of the deck a level's plays get through.
  const usedPerLevel = Math.min(1, 14 / Math.max(1, run.deck.length));
  switch (id) {
    case "piggy-bank":
      // Interest on whatever the bot tends to carry into each later shop.
      return (left - 1) * Math.min(5, Math.floor(Math.max(0, run.currency - relic.price) / 5) + 1);
    case "landlord": {
      // Holding it, the bot grows the deck (about GROWTH_PER_SHOP tiles a shop) and stops cutting; rent follows.
      let rent = 0;
      for (let k = 0; k < left; k++) {
        rent += Math.floor(Math.max(0, run.deck.length + GROWTH_PER_SHOP * k - LANDLORD_BASE_DECK) / 4);
      }
      return rent;
    }
    case "scrap-dealer": {
      // Only pays when the bot cuts upgraded tiles, which it seldom wants to.
      const upgraded = run.deck.filter((t) => t.mod && t.mod !== "cursed").length;
      return policy.game ? Math.min(upgraded, 2) * 2 : 0;
    }
    case "insurance-policy": {
      // Each glass tile played breaks half the time. Holding it, the bot buys the glass tiles it's offered
      // (about one every BUILD_TILE_EVERY shops), so count those too, at half weight since they arrive later.
      const glass = count("glass") + left / BUILD_TILE_EVERY / 2;
      return glass * usedPerLevel * 0.5 * 3 * left;
    }
    case "gold-standard": {
      // A coin per gold tile played, minus the points gold stops doubling (counted as coins at a rough rate).
      // Holding it, the bot also buys the gold tiles it's offered.
      const gold = count("gold") + left / BUILD_TILE_EVERY / 2;
      return gold * usedPerLevel * left - count("gold") * 2;
    }
    case "loan-shark":
      // 12 now, then 3 a level; the bot pays 6 to drop it once that's cheaper than keeping it.
      return 12 - Math.min(3 * left, 3 * 2 + 6);
    default:
      return relic.price * SCORING_RELIC_WORTH;
  }
}

/** Buys the relics worth most over their price, while any is worth more than it costs. */
function buyRelics(run: DeckRunState, policy: Policy, tally: Tally): DeckRunState {
  for (;;) {
    const shop = run.shop!;
    if (run.relics.length >= run.config.shop.relicSlots) return run;
    let pick = -1;
    let bestGain = 0;
    shop.offers.forEach((o, i) => {
      if (o?.kind !== "relic" || o.price > run.currency) return;
      const gain = relicWorth(run, o.id, policy) - o.price;
      if (gain > bestGain || (gain === bestGain && pick >= 0 && o.price > (shop.offers[pick] as { price: number }).price)) {
        pick = i;
        bestGain = gain;
      }
    });
    if (pick < 0) return run;
    const id = (shop.offers[pick] as { id: string }).id;
    const next = act(run, { type: "buy", index: pick });
    if (next === run) return run;
    tally.relicsBought.push(id);
    tally.relicCoins += next.currency - (run.currency - shop.offers[pick]!.price);
    run = next;
  }
}

/** Pays to get rid of Loan Shark once its remaining cost is more than the fee. */
function payOffLoans(run: DeckRunState, tally: Tally): DeckRunState {
  const index = run.relics.indexOf("loan-shark");
  if (index < 0 || 3 * levelsLeft(run) <= -deckSellPrice("loan-shark")) return run;
  const next = act(run, { type: "sell-relic", index });
  if (next !== run) tally.relicCoins += deckSellPrice("loan-shark");
  return next;
}

/** A tile counts as dead weight below this share of the deck's median usefulness. */
const GAME_CUT_BELOW = 0.5;

/** Cuts dead-weight tiles with the shop's own action, while the price is affordable. */
function applyGameCuts(run: DeckRunState, tally: Tally, rng: ReturnType<typeof createRng>): DeckRunState {
  // Landlord pays rent per tile, so the bot keeps every one.
  if (removeBlocked(run) || run.relics.includes("landlord")) return run;
  const u = tileUsefulness(run.deck, dict, { handSize: run.config.level.handSize, samples: SAMPLES, rng });
  const bar = medianOf(run.deck.map((t) => u.get(t.id) ?? 0)) * GAME_CUT_BELOW;
  const worst = run.deck.filter((t) => (u.get(t.id) ?? 0) < bar).sort((a, b) => (u.get(a.id) ?? 0) - (u.get(b.id) ?? 0));
  for (const tile of worst) {
    if (removeBlocked(run)) break;
    const cost = deckRemoveCost(run);
    const next = act(run, { type: "remove-tile", tileId: tile.id });
    if (next === run) break;
    tally.removals += 1;
    tally.paid += 1;
    tally.spend += cost;
    // Scrap Dealer's refund comes back in the same step.
    tally.relicCoins += next.currency - (run.currency - cost);
    run = next;
  }
  return run;
}

/** Applies the policy's cuts for this shop visit. Returns the run with tiles removed and coins spent. */
function applyCuts(run: DeckRunState, policy: Policy, tally: Tally, rng: ReturnType<typeof createRng>): DeckRunState {
  if (policy.game) return applyGameCuts(run, tally, rng);
  const room = run.deck.length - policy.floor;
  if (room <= 0) return run;
  let k = Math.min(policy.free?.(run) ?? 0, room);
  let money = run.currency;
  let paid = 0;
  if (policy.price) {
    while (k < room) {
      const price = policy.price(tally.paid + paid);
      if (price > money) break;
      money -= price;
      paid++;
      k++;
    }
  }
  if (k === 0) return run;
  const cut = tilesToCut(run.deck, k, "smart", dict, { handSize: run.config.level.handSize, samples: SAMPLES, rng });
  tally.removals += k;
  tally.paid += paid;
  tally.spend += run.currency - money;
  return { ...without(run, cut), currency: money };
}

/** Buys the offered tiles that beat the deck's median tile, then opens a pack with what's left. */
function buyTiles(run: DeckRunState, policy: Policy, tally: Tally, rng: ReturnType<typeof createRng>): DeckRunState {
  const handSize = run.config.level.handSize;
  const candidates: { index: number; price: number; tile: Tile }[] = [];
  run.shop!.offers.forEach((o, index) => {
    if (o?.kind !== "tile") return;
    const spec: TileSpec = { text: o.text, mod: o.mod };
    candidates.push({ index, price: o.price, tile: { id: -1 - candidates.length, ...spec } });
  });
  if (candidates.length > 0) {
    const u = tileUsefulness([...run.deck, ...candidates.map((c) => c.tile)], dict, { handSize, samples: SAMPLES, rng });
    const bar = medianOf(run.deck.map((t) => u.get(t.id) ?? 0));
    // Tiles a held relic pays for come first, then the rest by usefulness.
    const score = (c: (typeof candidates)[number]) => (relicWantsTile(run, c.tile) ? 1e6 : 0) + (u.get(c.tile.id) ?? 0);
    const ranked = candidates
      .filter((c) => (u.get(c.tile.id) ?? 0) > bar || relicWantsTile(run, c.tile))
      .sort((a, b) => score(b) - score(a));
    for (const c of ranked) {
      if (c.price > run.currency) continue;
      run = act(run, { type: "buy", index: c.index });
    }
  }

  const packIndex = run.shop!.offers.findIndex((o) => o?.kind === "pack");
  if (packIndex < 0 || run.shop!.offers[packIndex]!.price > run.currency) return run;
  run = act(run, { type: "buy", index: packIndex });
  const pack = run.shop!.openPack;
  if (!pack) return run;

  const options = pack.map((spec, j) => ({ j, tile: { id: -1 - j, ...spec } as Tile }));
  const u = tileUsefulness([...run.deck, ...options.map((o) => o.tile)], dict, { handSize, samples: SAMPLES, rng });
  const bar = medianOf(run.deck.map((t) => u.get(t.id) ?? 0));
  const wanted = options.filter((o) => relicWantsTile(run, o.tile));
  if (wanted.length > 0) {
    const pick = wanted.reduce((a, b) => ((u.get(b.tile.id) ?? 0) > (u.get(a.tile.id) ?? 0) ? b : a));
    return act(run, { type: "pick-pack-tile", index: pick.j });
  }
  const best = options.reduce((a, b) => ((u.get(b.tile.id) ?? 0) > (u.get(a.tile.id) ?? 0) ? b : a));
  if ((u.get(best.tile.id) ?? 0) > bar) return act(run, { type: "pick-pack-tile", index: best.j });

  // Nothing worth adding: trade the pack for a cut if the policy allows it.
  run = act(run, { type: "skip-pack" });
  if (policy.packCut && run.deck.length > policy.floor) {
    const cut = tilesToCut(run.deck, 1, "smart", dict, { handSize, samples: SAMPLES, rng });
    tally.removals += 1;
    run = without(run, cut);
  }
  return run;
}

function simulateRun(policy: Policy, i: number): Outcome {
  const starter = STARTER_DECKS[i % STARTER_DECKS.length]!;
  let run = createDeckRun(ctx, `thin-${i}`, starter.id);
  const rng = createRng("thin-run", policy.name, i);
  const tally: Tally = { removals: 0, paid: 0, spend: 0, stuck: false, relicsBought: [], relicCoins: 0 };

  for (let guard = 0; guard < 300 && run.phase !== "won" && run.phase !== "lost"; guard++) {
    if (run.phase === "level") {
      const r = playRunLevel(run, ctx);
      run = r.run;
      if (r.stuck) {
        tally.stuck = true;
        run = { ...run, phase: "lost" };
      }
    } else if (run.phase === "cleared") {
      run = act(run, { type: "continue" });
    } else {
      // Shop: relics first, then cuts, then tiles with whatever coins remain.
      tally.relicCoins += run.shop?.arrivalCoins ?? 0;
      run = payOffLoans(run, tally);
      run = buyRelics(run, policy, tally);
      run = applyCuts(run, policy, tally, rng);
      run = buyTiles(run, policy, tally, rng);
      run = act(run, { type: "leave-shop" });
    }
  }

  tally.relicCoins += run.history.reduce((sum, r) => sum + (r.reward?.relics ?? 0), 0);
  return {
    levelsCleared: run.history.filter((r) => r.reward).length,
    roundReached: run.round + 1,
    won: run.phase === "won",
    finalDeck: run.deck.length,
    tally,
  };
}

function buildPolicies(floor: number): Policy[] {
  return [
    { name: "no thinning", floor },
    { name: "boss reward: 1 free cut", floor, free: (run) => (run.kindIndex === 2 ? 1 : 0) },
    { name: "pack can become a cut", floor, packCut: true },
    { name: "shop, 2c each", floor, price: () => 2 },
    { name: "shop, 4c each", floor, price: () => 4 },
    { name: "shop, 8c each", floor, price: () => 8 },
    { name: "shop, 6c then +4 per cut", floor, price: (n) => 6 + 4 * n },
    { name: `shop, 4c each, floor 32`, floor: 32, price: () => 4 },
    { name: "game rules (4c, +4 per cut)", floor, game: true },
  ];
}

/** One slice of the work: runs [from, to) under one rule. */
interface Job {
  policy: number;
  from: number;
  to: number;
}

interface WorkerInit {
  floor: number;
}

/** Worker side: plays each job it's sent and posts the outcomes back. */
function serveJobs() {
  const { floor } = workerData as WorkerInit;
  const policies = buildPolicies(floor);
  parentPort!.on("message", (job: Job | null) => {
    if (!job) return process.exit(0);
    const outcomes: Outcome[] = [];
    for (let i = job.from; i < job.to; i++) outcomes.push(simulateRun(policies[job.policy]!, i));
    parentPort!.postMessage({ job, outcomes });
  });
}

/**
 * Plays every rule's runs on a pool of worker threads and returns the
 * outcomes per rule, in run order. Calls `onRuleDone` as each rule finishes.
 */
async function playAll(
  policies: Policy[],
  runs: number,
  floor: number,
  workers: number,
  onRuleDone: (policy: number) => void,
): Promise<Outcome[][]> {
  const results = policies.map(() => new Array<Outcome>(runs));
  const remaining = policies.map(() => runs);
  // Small slices keep every worker busy until the end.
  const chunk = Math.max(1, Math.ceil(runs / Math.max(4, Math.ceil((workers * 3) / policies.length))));
  const queue: Job[] = [];
  for (let from = 0; from < runs; from += chunk) {
    for (let p = 0; p < policies.length; p++) queue.push({ policy: p, from, to: Math.min(runs, from + chunk) });
  }

  if (workers <= 1) {
    for (const job of queue) {
      for (let i = job.from; i < job.to; i++) results[job.policy]![i] = simulateRun(policies[job.policy]!, i);
      if ((remaining[job.policy]! -= job.to - job.from) === 0) onRuleDone(job.policy);
    }
    return results;
  }

  await new Promise<void>((resolve, reject) => {
    let active = 0;
    const init: WorkerInit = { floor };
    for (let w = 0; w < Math.min(workers, queue.length); w++) {
      const worker = new Worker(new URL(import.meta.url), { workerData: init, argv: process.argv.slice(2) });
      active++;
      const feed = () => worker.postMessage(queue.shift() ?? null);
      worker.on("message", ({ job, outcomes }: { job: Job; outcomes: Outcome[] }) => {
        outcomes.forEach((o, k) => (results[job.policy]![job.from + k] = o));
        if ((remaining[job.policy]! -= outcomes.length) === 0) onRuleDone(job.policy);
        feed();
      });
      worker.on("error", reject);
      worker.on("exit", () => {
        if (--active === 0) resolve();
      });
      feed();
    }
  });
  return results;
}

async function runPolicies() {
  const runs = Number(opt("runs", "200"));
  const floor = Number(opt("floor", "24"));
  const workers = Number(opt("workers", String(Math.max(1, availableParallelism() - 1))));
  const policies = buildPolicies(floor);

  console.log(
    `PART 2: full runs. ${runs} runs per rule (starter decks rotate, same seeds for every rule), floor ${floor} tiles unless stated.\n` +
      `The bot pays off Loan Shark when keeping it costs more, buys the relics worth most over their price (coin relics by the\n` +
      `coins they should earn), then cuts (if the rule allows), then buys tiles that beat its median tile. It never rerolls or\n` +
      `uses consumables. "game rules" cuts with the shop's own action and prices, only tiles under half the deck's median usefulness.\n`,
  );

  const start = performance.now();
  console.log(`  ${workers > 1 ? `${workers} worker threads` : "1 thread"}`);
  const all = await playAll(policies, runs, floor, workers, (p) =>
    console.log(`  ${pad(policies[p]!.name, 28)} done at ${((performance.now() - start) / 1000).toFixed(0)}s`),
  );
  const results = new Map(policies.map((p, i) => [p.name, all[i]!]));
  console.log();

  const baseline = results.get("no thinning")!;
  const rows: (string | number)[][] = [
    ["rule", "levels cleared", "vs none", `round ${LAST_ROUND - 1}+`, `round ${LAST_ROUND}`, "wins", "final deck", "cuts/run", "coins on cuts", "stuck"],
  ];
  for (const policy of policies) {
    const o = results.get(policy.name)!;
    const diffs = o.map((x, i) => x.levelsCleared - baseline[i]!.levelsCleared);
    const dMean = mean(diffs);
    const se = Math.sqrt(mean(diffs.map((d) => (d - dMean) ** 2)) / o.length);
    rows.push([
      policy.name,
      fmt(mean(o.map((x) => x.levelsCleared)), 2),
      policy.name === "no thinning" ? "" : `${dMean >= 0 ? "+" : ""}${fmt(dMean, 2)} (±${fmt(se, 2)})`,
      pct(mean(o.map((x) => (x.roundReached >= LAST_ROUND - 1 ? 1 : 0)))),
      pct(mean(o.map((x) => (x.roundReached >= LAST_ROUND ? 1 : 0)))),
      pct(mean(o.map((x) => (x.won ? 1 : 0)))),
      fmt(mean(o.map((x) => x.finalDeck)), 1),
      fmt(mean(o.map((x) => x.tally.removals)), 1),
      fmt(mean(o.map((x) => x.tally.spend)), 1),
      pct(mean(o.map((x) => (x.tally.stuck ? 1 : 0)))),
    ]);
  }
  table(rows);

  // Which relics the bot takes under the game's own rules, and what the coin relics pay.
  const game = policies.find((p) => p.game);
  if (game) {
    const o = results.get(game.name)!;
    const bought = new Map<string, number>();
    for (const x of o) for (const id of new Set(x.tally.relicsBought)) bought.set(id, (bought.get(id) ?? 0) + 1);
    console.log(`\nRelics bought under "${game.name}" (share of runs):`);
    console.log(
      [...bought]
        .sort((a, b) => b[1] - a[1])
        .map(([id, n]) => `${getRelic(id).name} ${pct(n / o.length)}`)
        .join(" · "),
    );
    const withCoin = o.filter((x) => x.tally.relicsBought.some((id) => COIN_RELICS.has(id)));
    console.log(
      `Runs with a coin relic: ${pct(withCoin.length / o.length)}, earning ${fmt(mean(withCoin.map((x) => x.tally.relicCoins)), 1)} coins from relics per run.`,
    );
    // Per relic: runs that bought it, and what all relics paid in those runs.
    const rows: (string | number)[][] = [["coin relic", "bought in", "relic coins/run", "levels cleared"]];
    for (const id of COIN_RELICS) {
      const holders = o.filter((x) => x.tally.relicsBought.includes(id));
      if (holders.length === 0) continue;
      rows.push([
        getRelic(id).name,
        pct(holders.length / o.length),
        fmt(mean(holders.map((x) => x.tally.relicCoins)), 1),
        fmt(mean(holders.map((x) => x.levelsCleared)), 2),
      ]);
    }
    table(rows);
    console.log("(Longer runs visit more shops and so buy more relics, so holders clear more levels whether or not the relic helped.)");
  }

  console.log("\nWhere runs end without thinning (share of runs by the round they reached):");
  const hist = new Map<number, number>();
  for (const x of baseline) hist.set(x.roundReached, (hist.get(x.roundReached) ?? 0) + 1);
  console.log(
    [...hist].sort((a, b) => a[0] - b[0]).map(([r, n]) => `R${r} ${pct(n / baseline.length)}`).join("  "),
  );

  console.log(`\n${((performance.now() - start) / 1000).toFixed(0)}s`);
}

if (!isMainThread) serveJobs();
else {
  if (MODE === "curve" || MODE === "both") runCurve();
  if (MODE === "runs" || MODE === "both") await runPolicies();
}
