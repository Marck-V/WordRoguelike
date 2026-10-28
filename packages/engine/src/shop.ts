// The shop between levels: relic offers plus tile upgrades and consumables,
// all drawn from a seeded RNG so a run replays identically.
import { createRng, type Rng } from "./rng";
import type { TileMod } from "./board/types";
import { CONSUMABLES, TILE_UPGRADES, type ConsumableId } from "./items";
import { RELICS, type Rarity } from "./relics";

export type ShopOffer =
  | { kind: "relic"; id: string; price: number }
  | { kind: "tile"; id: TileMod; price: number }
  | { kind: "consumable"; id: ConsumableId; price: number };

export interface ShopState {
  /** Null once bought. */
  offers: (ShopOffer | null)[];
  rerolls: number;
  rerollCost: number;
}

export interface ShopConfig {
  relicOffers: number;
  itemOffers: number;
  baseRerollCost: number;
  /** Added to the reroll cost after each reroll in the same visit. */
  rerollCostStep: number;
  relicSlots: number;
  consumableSlots: number;
  rarityWeights: Record<Rarity, number>;
}

export const DEFAULT_SHOP_CONFIG: ShopConfig = {
  relicOffers: 3,
  itemOffers: 2,
  baseRerollCost: 2,
  rerollCostStep: 1,
  relicSlots: 5,
  consumableSlots: 2,
  rarityWeights: { common: 6, uncommon: 3, rare: 1 },
};

function weightedPick<T>(rng: Rng, items: readonly T[], weight: (item: T) => number): T {
  const total = items.reduce((sum, item) => sum + weight(item), 0);
  let roll = rng.next() * total;
  for (const item of items) {
    roll -= weight(item);
    if (roll < 0) return item;
  }
  return items[items.length - 1]!;
}

export function createShop(
  seed: string,
  round: number,
  kindIndex: number,
  rerolls: number,
  ownedRelics: readonly string[],
  config: ShopConfig = DEFAULT_SHOP_CONFIG,
): ShopState {
  const rng = createRng(seed, "shop", round, kindIndex, rerolls);
  const offers: ShopOffer[] = [];

  let pool = RELICS.filter((r) => !ownedRelics.includes(r.id));
  for (let i = 0; i < config.relicOffers && pool.length > 0; i++) {
    const relic = weightedPick(rng, pool, (r) => config.rarityWeights[r.rarity]);
    pool = pool.filter((r) => r !== relic);
    offers.push({ kind: "relic", id: relic.id, price: relic.price });
  }

  const items: ShopOffer[] = [
    ...TILE_UPGRADES.map((t): ShopOffer => ({ kind: "tile", id: t.id, price: t.price })),
    ...CONSUMABLES.map((c): ShopOffer => ({ kind: "consumable", id: c.id, price: c.price })),
  ];
  for (const item of rng.shuffle(items).slice(0, config.itemOffers)) offers.push(item);

  return { offers, rerolls, rerollCost: config.baseRerollCost + config.rerollCostStep * rerolls };
}
