// A deck-mode run: pick a starter deck, then play rounds of small, big and boss
// levels with rising targets. Clearing a level pays coins for the shop, which
// grows and shapes the deck. Pure reducer, like the board run.
import type { Tile, TargetEntry } from "../board/types";
import { bossForRound, bossRule, type BossId } from "../bosses";
import type { Dictionary } from "../dictionary";
import { getRelic } from "../relics";
import { createRng } from "../rng";
import { LEVEL_KINDS, type LevelKind, type LevelResult, type Reward, type RunSummary } from "../run";
import { buildStarterDeck, getStarterDeck, type StarterDeckId } from "./deck";
import { createHandLevel, DEFAULT_HAND_LEVEL, handLevelReducer, type HandLevelAction, type HandLevelConfig, type HandLevelState } from "./level";
import { createDeckShop, DEFAULT_DECK_SHOP, type DeckConsumableId, type DeckShopConfig, type DeckShopState } from "./shop";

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
  overkillStep: number;
  maxOverkillReward: number;
  shop: DeckShopConfig;
}

export const DEFAULT_DECK_RUN: DeckRunConfig = {
  rounds: 8,
  level: DEFAULT_HAND_LEVEL,
  baseTarget: 60,
  roundGrowth: 1.4,
  kindTargetMult: { small: 1, big: 1.35, boss: 1.7 },
  clearReward: { small: 3, big: 4, boss: 5 },
  rewardPerPlayLeft: 1,
  overkillStep: 0.5,
  maxOverkillReward: 3,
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
}

export type DeckRunAction =
  | { type: "level"; action: HandLevelAction }
  | { type: "use-consumable"; index: number }
  | { type: "continue" }
  /** `tileId` picks the deck tile for an upgrade offer. */
  | { type: "buy"; index: number; tileId?: number }
  | { type: "sell-relic"; index: number }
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
  const factor = boss ? bossRule(boss, "deck").targetFactor : 1;
  const raw = config.baseTarget * config.roundGrowth ** round * config.kindTargetMult[kind] * factor;
  return Math.max(5, Math.round(raw / 5) * 5);
}

/** Relics sell back for half their price, rounded down. */
export const deckSellPrice = (relicId: string) => Math.floor(getRelic(relicId).price / 2);

type LevelInputs = Pick<DeckRunState, "seed" | "config" | "round" | "kindIndex" | "deck" | "relics">;

function startLevel(run: LevelInputs): HandLevelState {
  const kind = deckLevelKind(run);
  const boss = kind === "boss" ? bossForRound(run.seed, run.round) : null;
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
  return {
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
  };
}

export function computeDeckReward(config: DeckRunConfig, kind: LevelKind, level: HandLevelState): Reward {
  const clear = config.clearReward[kind];
  const submissionsLeft = level.playsLeft * config.rewardPerPlayLeft;
  const overkillShare = (level.score - level.targetScore) / level.targetScore;
  const overkill = Math.min(config.maxOverkillReward, Math.max(0, Math.floor(overkillShare / config.overkillStep)));
  const relics = level.relics.reduce(
    (sum, id) => sum + (getRelic(id).onLevelEnd?.({ submissionsLeft: level.playsLeft }).coins ?? 0),
    0,
  );
  return { clear, submissionsLeft, overkill, relics, total: clear + submissionsLeft + overkill + relics };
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
  const reward = level.status === "won" ? computeDeckReward(run.config, kind, level) : null;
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
  }
}

const isFinalLevel = (run: DeckRunState) =>
  run.round === run.config.rounds - 1 && run.kindIndex === LEVEL_KINDS.length - 1;

function openShop(run: DeckRunState, ctx: DeckRunContext, rerolls: number, removals: number): DeckShopState {
  return createDeckShop({
    seed: run.seed,
    round: run.round,
    kindIndex: run.kindIndex,
    rerolls,
    removals,
    ownedRelics: run.relics,
    targets: ctx.targets,
    config: run.config.shop,
  });
}

export function deckRunReducer(run: DeckRunState, action: DeckRunAction, ctx: DeckRunContext): DeckRunState {
  switch (action.type) {
    case "level":
      if (run.phase !== "level") return run;
      return finishLevelIfOver(run, handLevelReducer(run.level, action.action, ctx.dict));

    case "use-consumable": {
      const id = run.consumables[action.index];
      if (run.phase !== "level" || !id) return run;
      return {
        ...run,
        consumables: run.consumables.filter((_, i) => i !== action.index),
        level: useConsumable(run.level, id),
      };
    }

    case "continue": {
      if (run.phase !== "cleared") return run;
      if (isFinalLevel(run)) return { ...run, phase: "won" };
      return { ...run, phase: "shop", shop: openShop(run, ctx, 0, 0) };
    }

    case "buy": {
      const shop = run.shop;
      const offer = shop?.offers[action.index];
      if (run.phase !== "shop" || !shop || !offer || offer.price > run.currency) return run;
      const next: DeckRunState = {
        ...run,
        currency: run.currency - offer.price,
        shop: { ...shop, offers: shop.offers.map((o, i) => (i === action.index ? null : o)) },
      };
      switch (offer.kind) {
        case "relic":
          if (run.relics.length >= run.config.shop.relicSlots) return run;
          return { ...next, relics: [...run.relics, offer.id] };
        case "consumable":
          if (run.consumables.length >= run.config.shop.consumableSlots) return run;
          return { ...next, consumables: [...run.consumables, offer.id] };
        case "tile":
          return { ...next, deck: [...run.deck, { id: run.nextTileId, text: offer.text }], nextTileId: run.nextTileId + 1 };
        case "upgrade": {
          const target = run.deck.find((t) => t.id === action.tileId);
          if (!target) return run;
          const upgraded: Tile = { ...target, mod: offer.id };
          if (offer.id === "wildcard") {
            upgraded.wildIndex = createRng(run.seed, "wild", target.id).int(target.text.length);
          } else delete upgraded.wildIndex;
          return { ...next, deck: run.deck.map((t) => (t.id === target.id ? upgraded : t)) };
        }
      }
    }

    case "sell-relic": {
      const id = run.relics[action.index];
      if (run.phase !== "shop" || !id) return run;
      return {
        ...run,
        relics: run.relics.filter((_, i) => i !== action.index),
        currency: run.currency + deckSellPrice(id),
      };
    }

    case "remove-tile": {
      const shop = run.shop;
      if (run.phase !== "shop" || !shop || shop.removeCost > run.currency) return run;
      if (run.deck.length <= run.config.shop.minDeckSize || !run.deck.some((t) => t.id === action.tileId)) return run;
      const removals = shop.removals + 1;
      return {
        ...run,
        currency: run.currency - shop.removeCost,
        deck: run.deck.filter((t) => t.id !== action.tileId),
        shop: {
          ...shop,
          removals,
          removeCost: run.config.shop.baseRemoveCost + run.config.shop.removeCostStep * removals,
        },
      };
    }

    case "reroll-shop": {
      const shop = run.shop;
      if (run.phase !== "shop" || !shop || shop.rerollCost > run.currency) return run;
      return {
        ...run,
        currency: run.currency - shop.rerollCost,
        shop: openShop(run, ctx, shop.rerolls + 1, shop.removals),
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
      return { ...next, level: startLevel(next) };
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
