// The deck-mode shop: relics, new tiles for the deck, upgrades applied to a
// tile the player picks, consumables, and paid tile removal.
import type { TargetEntry } from "../board/types";
import type { UpgradeMod } from "../items";
import { relicsFor, type Rarity } from "../relics";
import { createRng, type Rng } from "../rng";
import { fragmentFrequency, weightedFragment } from "./deck";

export type DeckConsumableId = "extra-play" | "extra-discard" | "mulligan";

export const DECK_CONSUMABLES: readonly { id: DeckConsumableId; name: string; description: string; price: number }[] = [
  { id: "extra-play", name: "Extra play", description: "+1 play this level.", price: 4 },
  { id: "extra-discard", name: "Extra discard", description: "+1 discard this level.", price: 2 },
  { id: "mulligan", name: "Mulligan", description: "Swap your whole hand for new tiles without using a discard.", price: 3 },
];

export const DECK_UPGRADES: readonly { id: UpgradeMod; name: string; description: string; price: number }[] = [
  { id: "gold", name: "Gild", description: "Make one of your tiles gold: its chips count double.", price: 3 },
  { id: "glass", name: "Glaze", description: "Make one of your tiles glass: +6 bonus, but it breaks when played.", price: 2 },
  { id: "wildcard", name: "Wild", description: "Make one of your tiles wild: one of its letters matches any letter.", price: 4 },
];

export type DeckShopOffer =
  | { kind: "relic"; id: string; price: number }
  /** A new tile for the deck. */
  | { kind: "tile"; text: string; price: number }
  /** An upgrade for a deck tile chosen when buying. */
  | { kind: "upgrade"; id: UpgradeMod; price: number }
  | { kind: "consumable"; id: DeckConsumableId; price: number };

export interface DeckShopState {
  /** Null once bought. */
  offers: (DeckShopOffer | null)[];
  rerolls: number;
  rerollCost: number;
  /** Tiles removed this visit; each removal costs more. */
  removals: number;
  removeCost: number;
}

export interface DeckShopConfig {
  relicOffers: number;
  tileOffers: number;
  upgradeOffers: number;
  consumableOffers: number;
  tilePrice: number;
  baseRerollCost: number;
  rerollCostStep: number;
  baseRemoveCost: number;
  removeCostStep: number;
  relicSlots: number;
  consumableSlots: number;
  /** Removal stops at this deck size, so the deck can't be thinned to nothing. */
  minDeckSize: number;
  rarityWeights: Record<Rarity, number>;
}

export const DEFAULT_DECK_SHOP: DeckShopConfig = {
  relicOffers: 2,
  tileOffers: 2,
  upgradeOffers: 1,
  consumableOffers: 1,
  tilePrice: 2,
  baseRerollCost: 2,
  rerollCostStep: 1,
  baseRemoveCost: 2,
  removeCostStep: 1,
  relicSlots: 5,
  consumableSlots: 2,
  minDeckSize: 24,
  rarityWeights: { common: 6, uncommon: 3, rare: 1 },
};

function weightedPick<T>(rng: Rng, items: readonly T[], weight: (item: T) => number): T {
  const total = items.reduce((sum, item) => sum + weight(item), 0);
  let roll = rng.next() * total;
  for (const item of items) if ((roll -= weight(item)) < 0) return item;
  return items[items.length - 1]!;
}

export function createDeckShop(opts: {
  seed: string;
  round: number;
  kindIndex: number;
  rerolls: number;
  removals: number;
  ownedRelics: readonly string[];
  targets: readonly TargetEntry[];
  config?: DeckShopConfig;
}): DeckShopState {
  const config = opts.config ?? DEFAULT_DECK_SHOP;
  const rng = createRng(opts.seed, "deck-shop", opts.round, opts.kindIndex, opts.rerolls);
  const offers: DeckShopOffer[] = [];

  let pool = relicsFor("deck").filter((r) => !opts.ownedRelics.includes(r.id));
  for (let i = 0; i < config.relicOffers && pool.length > 0; i++) {
    const relic = weightedPick(rng, pool, (r) => config.rarityWeights[r.rarity]);
    pool = pool.filter((r) => r !== relic);
    offers.push({ kind: "relic", id: relic.id, price: relic.price });
  }

  const fragments = fragmentFrequency(opts.targets);
  const offered = new Set<string>();
  while (offers.filter((o) => o.kind === "tile").length < config.tileOffers) {
    const text = weightedFragment(rng, fragments);
    if (offered.has(text)) continue;
    offered.add(text);
    offers.push({ kind: "tile", text, price: config.tilePrice });
  }

  for (const u of rng.shuffle(DECK_UPGRADES).slice(0, config.upgradeOffers)) {
    offers.push({ kind: "upgrade", id: u.id, price: u.price });
  }
  for (const c of rng.shuffle(DECK_CONSUMABLES).slice(0, config.consumableOffers)) {
    offers.push({ kind: "consumable", id: c.id, price: c.price });
  }

  return {
    offers,
    rerolls: opts.rerolls,
    rerollCost: config.baseRerollCost + config.rerollCostStep * opts.rerolls,
    removals: opts.removals,
    removeCost: config.baseRemoveCost + config.removeCostStep * opts.removals,
  };
}
