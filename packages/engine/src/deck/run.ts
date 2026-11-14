// A deck-mode run: pick a starter deck, then play rounds of small, big and boss
// levels with rising targets. Clearing a level pays coins for the shop, which
// grows and shapes the deck. A pure reducer: the same seed and actions always give the same run.
import type { Tile, TargetEntry } from "../types";
import { bossForRound, getBoss, type BossId } from "../bosses";
import type { Dictionary } from "../dictionary";
import { getRelic, type RelicDef } from "../relics";
import { createRng } from "../rng";
import { buildStarterDeck, getStarterDeck, type StarterDeckId } from "./deck";
import {
  createHandLevel,
  DEFAULT_HAND_LEVEL,
  handLevelReducer,
  settleHandLevel,
  type HandLevelAction,
  type HandLevelConfig,
  type HandLevelState,
} from "./level";
import {
  createDeckShop,
  DEFAULT_DECK_SHOP,
  getPack,
  openTilePack,
  withShopDefaults,
  type DeckConsumableId,
  type DeckShopConfig,
  type DeckShopState,
  type TileSpec,
  TILE_MOD_INFO,
} from "./shop";

/** Each round is a small, a big and a boss level. */
export const LEVEL_KINDS = ["small", "big", "boss"] as const;
export type LevelKind = (typeof LEVEL_KINDS)[number];

export interface Reward {
  clear: number;
  /** Coins for plays left over. (Named from before plays were called plays; kept so saves still read.) */
  submissionsLeft: number;
  overkill: number;
  /** Coins from relics: earned during the level and paid at its end (negative for a running cost). */
  relics: number;
  total: number;
}

export interface LevelResult {
  round: number;
  kind: LevelKind;
  targetScore: number;
  score: number;
  wordsFound: number;
  /** Highest-scoring word of the level, if any was played. */
  bestWord: { word: string; score: number } | null;
  /** Null when the level was lost. */
  reward: Reward | null;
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

export interface DeckRunConfig {
  rounds: number;
  level: HandLevelConfig;
  /** Round 1 small-level target. */
  baseTarget: number;
  /** Targets multiply by this each round. */
  roundGrowth: number;
  kindTargetMult: Record<LevelKind, number>;
  clearReward: Record<LevelKind, number>;
  rewardPerPlayLeft: number;
  /** Points over the target per extra coin. */
  overkillPointsPerCoin: number;
  shop: DeckShopConfig;
  /** Bosses this run never meets. */
  excludedBosses?: BossId[];
}

export const DEFAULT_DECK_RUN: DeckRunConfig = {
  rounds: 4,
  level: DEFAULT_HAND_LEVEL,
  baseTarget: 51,
  roundGrowth: 1.4,
  kindTargetMult: { small: 1, big: 1.35, boss: 1.7 },
  clearReward: { small: 3, big: 4, boss: 5 },
  rewardPerPlayLeft: 1,
  overkillPointsPerCoin: 10,
  shop: DEFAULT_DECK_SHOP,
};

export type DeckRunPhase = "level" | "cleared" | "shop" | "won" | "lost";

export interface DeckRunState {
  mode: "deck";
  seed: string;
  config: DeckRunConfig;
  starterDeck: StarterDeckId;
  deck: Tile[];
  nextTileId: number;
  round: number;
  kindIndex: number;
  currency: number;
  phase: DeckRunPhase;
  level: HandLevelState;
  relics: string[];
  consumables: DeckConsumableId[];
  shop: DeckShopState | null;
  history: LevelResult[];
  /** Tiles cut in the shop this run; each makes the next cut dearer. Missing on older saves. */
  removals?: number;
}

export type DeckRunAction =
  | { type: "level"; action: HandLevelAction }
  | { type: "use-consumable"; index: number }
  | { type: "continue" }
  /** Buying a pack opens it; then pick one of its tiles or skip. */
  | { type: "buy"; index: number }
  | { type: "pick-pack-tile"; index: number }
  | { type: "skip-pack" }
  | { type: "sell-relic"; index: number }
  /** Cuts a tile from the deck for good. */
  | { type: "remove-tile"; tileId: number }
  | { type: "reroll-shop" }
  | { type: "leave-shop" };

export interface DeckRunContext {
  dict: Dictionary;
  targets: readonly TargetEntry[];
}

export const deckLevelKind = (run: Pick<DeckRunState, "kindIndex">): LevelKind => LEVEL_KINDS[run.kindIndex]!;

/** Rounded to the nearest 5 so targets read cleanly. */
export function deckTarget(config: DeckRunConfig, round: number, kind: LevelKind, boss: BossId | null): number {
  const factor = boss ? getBoss(boss).targetFactor : 1;
  const raw = config.baseTarget * config.roundGrowth ** round * config.kindTargetMult[kind] * factor;
  return Math.max(5, Math.round(raw / 5) * 5);
}

/** Relics sell back for half their price, rounded down, unless the relic says otherwise (it can cost coins to get rid of). */
export const deckSellPrice = (relicId: string) => {
  const relic = getRelic(relicId);
  return relic.sellPrice ?? Math.floor(relic.price / 2);
};

/** What the next tile cut costs: it rises with every cut made this run. */
export function deckRemoveCost(run: Pick<DeckRunState, "config" | "removals">): number {
  const shop = withShopDefaults(run.config.shop);
  return shop.removeBaseCost + shop.removeCostStep * (run.removals ?? 0);
}

/** Why the player can't cut a tile right now, or null if they can. */
export function removeBlocked(run: DeckRunState): "deck-too-small" | "too-expensive" | null {
  if (run.deck.length <= withShopDefaults(run.config.shop).minDeckSize) return "deck-too-small";
  if (deckRemoveCost(run) > run.currency) return "too-expensive";
  return null;
}

/** Coins a set of relics pays from one hook. */
function relicCoins(relics: readonly string[], pay: (relic: RelicDef) => { coins?: number } | undefined): number {
  return relics.reduce((sum, id) => sum + (pay(getRelic(id))?.coins ?? 0), 0);
}

type LevelInputs = Pick<DeckRunState, "seed" | "config" | "round" | "kindIndex" | "deck" | "relics">;

function startLevel(run: LevelInputs): HandLevelState {
  const kind = deckLevelKind(run);
  const boss = kind === "boss" ? bossForRound(run.seed, run.round, run.config.excludedBosses) : null;
  return createHandLevel({
    deck: run.deck,
    targetScore: deckTarget(run.config, run.round, kind, boss),
    relics: run.relics.slice(),
    boss,
    rng: createRng(run.seed, "deck-level", run.round, run.kindIndex),
    config: run.config.level,
  });
}

export function createDeckRun(
  ctx: DeckRunContext,
  seed: string,
  starterDeck: StarterDeckId,
  baseConfig: DeckRunConfig = DEFAULT_DECK_RUN,
): DeckRunState {
  const { perk } = getStarterDeck(starterDeck);
  const config: DeckRunConfig = {
    ...baseConfig,
    level: {
      ...baseConfig.level,
      discards: baseConfig.level.discards + (perk.discards ?? 0),
      handSize: baseConfig.level.handSize + (perk.handSize ?? 0),
    },
  };
  const deck = buildStarterDeck(starterDeck, ctx.targets, createRng(seed, "starter", starterDeck));
  const relics = perk.relics?.slice() ?? [];
  const base = { seed, config, round: 0, kindIndex: 0, deck, relics };
  return settleRun(
    {
      mode: "deck",
      ...base,
      starterDeck,
      nextTileId: deck.length,
      currency: perk.coins ?? 0,
      phase: "level",
      level: startLevel(base),
      consumables: [],
      shop: null,
      history: [],
    },
    ctx.dict,
  );
}

/** Consumables that can still get a player out of a hand with no word and no discards. */
const RESCUES: readonly DeckConsumableId[] = ["extra-discard", "mulligan", "wider-hand", "second-wind"];

/**
 * Ends the level at once if it starts or changes into a position with no way
 * forward, unless a held consumable could still help.
 */
function settleRun(run: DeckRunState, dict: Dictionary): DeckRunState {
  const canRescue = run.consumables.some((c) => RESCUES.includes(c));
  return finishLevelIfOver(run, settleHandLevel(run.level, dict, canRescue));
}

export function computeDeckReward(config: DeckRunConfig, kind: LevelKind, level: HandLevelState, deckSize = 0): Reward {
  const clear = config.clearReward[kind];
  const submissionsLeft = level.playsLeft * config.rewardPerPlayLeft;
  // Runs saved before this setting existed fall back to the default.
  const perCoin = config.overkillPointsPerCoin ?? DEFAULT_DECK_RUN.overkillPointsPerCoin;
  const overkill = Math.max(0, Math.floor((level.score - level.targetScore) / perCoin));
  // Coins relics earned during the level, plus their level-end pay (which can be a cost).
  const relics =
    (level.coinsEarned ?? 0) + relicCoins(level.relics, (r) => r.onLevelEnd?.({ playsLeft: level.playsLeft, deckSize }));
  return { clear, submissionsLeft, overkill, relics, total: Math.max(0, clear + submissionsLeft + overkill + relics) };
}

function bestWord(level: HandLevelState): LevelResult["bestWord"] {
  const best = level.played.reduce<HandLevelState["played"][number] | null>(
    (top, p) => (!top || p.score.total > top.score.total ? p : top),
    null,
  );
  return best && { word: best.word, score: best.score.total };
}

function finishLevelIfOver(run: DeckRunState, level: HandLevelState): DeckRunState {
  if (level.status === "playing") return { ...run, level };
  const kind = deckLevelKind(run);
  const reward = level.status === "won" ? computeDeckReward(run.config, kind, level, run.deck.length) : null;
  const result: LevelResult = {
    round: run.round,
    kind,
    targetScore: level.targetScore,
    score: level.score,
    wordsFound: level.played.length,
    bestWord: bestWord(level),
    reward,
  };
  return {
    ...run,
    level,
    // Glass that broke this level is gone from the deck for good.
    deck: run.deck.filter((t) => !level.destroyed.includes(t.id)),
    history: [...run.history, result],
    currency: run.currency + (reward?.total ?? 0),
    phase: reward ? "cleared" : "lost",
  };
}

function useConsumable(level: HandLevelState, id: DeckConsumableId): HandLevelState {
  switch (id) {
    case "extra-play":
      return { ...level, playsLeft: level.playsLeft + 1 };
    case "extra-discard":
      return { ...level, discardsLeft: level.discardsLeft + 1 };
    case "mulligan": {
      const drawPile = level.drawPile.slice();
      const hand: number[] = [];
      while (hand.length < level.config.handSize && drawPile.length > 0) hand.push(drawPile.shift()!);
      if (hand.length === 0) return level;
      return {
        ...level,
        hand,
        drawPile,
        spent: [...level.spent, ...level.hand],
        hidden: level.hidden.filter((h) => !level.hand.includes(h)),
        selected: [],
      };
    }
    case "wider-hand": {
      // The bigger hand lasts the whole level, since refills draw up to the new size.
      const handSize = level.config.handSize + 2;
      const hand = level.hand.slice();
      const drawPile = level.drawPile.slice();
      while (hand.length < handSize && drawPile.length > 0) hand.push(drawPile.shift()!);
      return { ...level, config: { ...level.config, handSize }, hand, drawPile };
    }
    case "second-wind":
      return { ...level, playsLeft: level.playsLeft + 1, discardsLeft: level.discardsLeft + 1 };
  }
}

const isFinalLevel = (run: DeckRunState) =>
  run.round === run.config.rounds - 1 && run.kindIndex === LEVEL_KINDS.length - 1;

/** Adds a new tile to the deck with the next free id. */
function addTile(run: DeckRunState, spec: TileSpec): DeckRunState {
  return { ...run, deck: [...run.deck, { id: run.nextTileId, ...spec }], nextTileId: run.nextTileId + 1 };
}

function openShop(run: DeckRunState, ctx: DeckRunContext, rerolls: number): DeckShopState {
  return createDeckShop({
    seed: run.seed,
    round: run.round,
    kindIndex: run.kindIndex,
    rerolls,
    ownedRelics: run.relics,
    targets: ctx.targets,
    config: run.config.shop,
  });
}

export function deckRunReducer(run: DeckRunState, action: DeckRunAction, ctx: DeckRunContext): DeckRunState {
  switch (action.type) {
    case "level":
      if (run.phase !== "level") return run;
      return settleRun({ ...run, level: handLevelReducer(run.level, action.action, ctx.dict) }, ctx.dict);

    case "use-consumable": {
      const id = run.consumables[action.index];
      if (run.phase !== "level" || !id) return run;
      return settleRun(
        {
          ...run,
          consumables: run.consumables.filter((_, i) => i !== action.index),
          level: useConsumable(run.level, id),
        },
        ctx.dict,
      );
    }

    case "continue": {
      if (run.phase !== "cleared") return run;
      if (isFinalLevel(run)) return { ...run, phase: "won" };
      const arrivalCoins = relicCoins(run.relics, (r) => r.onShopEnter?.({ currency: run.currency }));
      return {
        ...run,
        phase: "shop",
        currency: run.currency + arrivalCoins,
        shop: { ...openShop(run, ctx, 0), arrivalCoins },
      };
    }

    case "buy": {
      const shop = run.shop;
      const offer = shop?.offers[action.index];
      if (run.phase !== "shop" || !shop || shop.openPack || !offer || offer.price > run.currency) return run;
      const slots = withShopDefaults(run.config.shop);
      const next: DeckRunState = {
        ...run,
        currency: run.currency - offer.price,
        shop: { ...shop, offers: shop.offers.map((o, i) => (i === action.index ? null : o)) },
      };
      switch (offer.kind) {
        case "relic":
          if (run.relics.length >= slots.relicSlots) return run;
          return {
            ...next,
            relics: [...run.relics, offer.id],
            currency: next.currency + (getRelic(offer.id).onBuy?.().coins ?? 0),
          };
        case "consumable":
          if (run.consumables.length >= slots.consumableSlots) return run;
          return { ...next, consumables: [...run.consumables, offer.id] };
        case "tile": {
          const { kind: _kind, price: _price, ...spec } = offer;
          return addTile(next, spec);
        }
        case "pack": {
          const openPack = openTilePack({
            seed: run.seed,
            round: run.round,
            kindIndex: run.kindIndex,
            rerolls: shop.rerolls,
            offerIndex: action.index,
            packId: offer.id,
            targets: ctx.targets,
          });
          return { ...next, shop: { ...next.shop!, openPack, openPackId: getPack(offer.id).id } };
        }
        default:
          // An offer kind this version no longer sells (from an older save).
          return run;
      }
    }

    case "pick-pack-tile": {
      const spec = run.shop?.openPack?.[action.index];
      if (run.phase !== "shop" || !spec) return run;
      return addTile({ ...run, shop: { ...run.shop!, openPack: null, openPackId: null } }, spec);
    }

    case "skip-pack": {
      if (run.phase !== "shop" || !run.shop?.openPack) return run;
      return { ...run, shop: { ...run.shop, openPack: null, openPackId: null } };
    }

    case "sell-relic": {
      const id = run.relics[action.index];
      // A relic that costs coins to get rid of needs those coins on hand.
      if (run.phase !== "shop" || !id || run.currency + deckSellPrice(id) < 0) return run;
      return {
        ...run,
        relics: run.relics.filter((_, i) => i !== action.index),
        currency: run.currency + deckSellPrice(id),
      };
    }

    case "remove-tile": {
      const tile = run.deck.find((t) => t.id === action.tileId);
      if (run.phase !== "shop" || run.shop?.openPack || !tile || removeBlocked(run)) return run;
      const upgradePrice = tile.mod && tile.mod !== "cursed" ? TILE_MOD_INFO[tile.mod].extraPrice : 0;
      const refund = relicCoins(run.relics, (r) => r.onTileRemoved?.({ tile, upgradePrice }));
      return {
        ...run,
        deck: run.deck.filter((t) => t.id !== tile.id),
        currency: run.currency - deckRemoveCost(run) + refund,
        removals: (run.removals ?? 0) + 1,
      };
    }

    case "reroll-shop": {
      const shop = run.shop;
      if (run.phase !== "shop" || !shop || shop.openPack || shop.rerollCost > run.currency) return run;
      return {
        ...run,
        currency: run.currency - shop.rerollCost,
        shop: openShop(run, ctx, shop.rerolls + 1),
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
      return settleRun({ ...next, level: startLevel(next) }, ctx.dict);
    }
  }
}

/** Totals for the run so far, including a level still in progress (e.g. when abandoning). */
export function summarizeDeckRun(run: DeckRunState): RunSummary {
  const inProgress = run.phase === "level" ? run.level : null;
  const bestWords = [...run.history.map((r) => r.bestWord), inProgress && bestWord(inProgress)];
  return {
    bestWord: bestWords.reduce<RunSummary["bestWord"]>((top, w) => (w && (!top || w.score > top.score) ? w : top), null),
    totalScore: run.history.reduce((sum, r) => sum + r.score, 0) + (inProgress?.score ?? 0),
    levelsCleared: run.history.filter((r) => r.reward).length,
    roundReached: run.round + 1,
    wordsFound: run.history.reduce((sum, r) => sum + r.wordsFound, 0) + (inProgress?.played.length ?? 0),
    currencyEarned: run.history.reduce((sum, r) => sum + (r.reward?.total ?? 0), 0),
  };
}
