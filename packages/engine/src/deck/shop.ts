// The deck-mode shop: relics, individual tiles and a tile pack for the deck,
// and consumables. Deck-building comes from choosing what to add; there is
// no way to remove tiles, so every addition is a trade-off against dilution.
import type { Tile, TargetEntry } from "../board/types";
import type { UpgradeMod } from "../items";
import { relicsFor, type Rarity } from "../relics";
import { createRng, type Rng } from "../rng";
import { fragmentFrequency, tileChips, weightedFragment } from "./deck";

export type DeckConsumableId = "extra-play" | "extra-discard" | "mulligan";

export const DECK_CONSUMABLES: readonly { id: DeckConsumableId; name: string; description: string; price: number }[] = [
  { id: "extra-play", name: "Extra play", description: "+1 play this level.", price: 4 },
  { id: "extra-discard", name: "Extra discard", description: "+1 discard this level.", price: 2 },
  { id: "mulligan", name: "Mulligan", description: "Swap your whole hand for new tiles without using a discard.", price: 3 },
];

/** What an upgraded tile does, and what the upgrade adds to its price. */
export const TILE_MOD_INFO: Readonly<Record<UpgradeMod, { name: string; description: string; extraPrice: number }>> = {
  gold: { name: "Gold", description: "Its chips count double.", extraPrice: 2 },
  glass: { name: "Glass", description: "+6 bonus, but it breaks when played.", extraPrice: 1 },
  wildcard: { name: "Wild", description: "One of its letters matches any letter.", extraPrice: 3 },
};

/** A tile not yet in the deck; it gets an id when added. */
export type TileSpec = Omit<Tile, "id">;

export type DeckShopOffer =
  | { kind: "relic"; id: string; price: number }
  /** One tile for the deck, possibly upgraded. */
  | ({ kind: "tile"; price: number } & TileSpec)
  /** Opens to show several tiles; the player keeps one. */
  | { kind: "pack"; size: number; price: number }
  | { kind: "consumable"; id: DeckConsumableId; price: number };

export interface DeckShopState {
  /** Null once bought. */
  offers: (DeckShopOffer | null)[];
  rerolls: number;
  rerollCost: number;
  /** Tiles shown by an opened pack, waiting for the player to pick one or skip. */
  openPack: TileSpec[] | null;
}

export interface DeckShopConfig {
  relicOffers: number;
  tileOffers: number;
  packOffers: number;
  consumableOffers: number;
  tilePrice: number;
  packPrice: number;
  packSize: number;
  /** Chance an individual tile offer comes upgraded. */
  tileModChance: number;
  /** Chance each tile in a pack comes upgraded. */
  packModChance: number;
  baseRerollCost: number;
  rerollCostStep: number;
  relicSlots: number;
  consumableSlots: number;
  rarityWeights: Record<Rarity, number>;
}

export const DEFAULT_DECK_SHOP: DeckShopConfig = {
  relicOffers: 2,
  tileOffers: 3,
  packOffers: 1,
  consumableOffers: 1,
  tilePrice: 2,
  packPrice: 4,
  packSize: 4,
  tileModChance: 0.2,
  packModChance: 0.5,
  baseRerollCost: 2,
  rerollCostStep: 1,
  relicSlots: 5,
  consumableSlots: 2,
  rarityWeights: { common: 6, uncommon: 3, rare: 1 },
};

/**
 * Saved runs keep the shop config they started with; fill in fields added
 * since. Configs from before tile packs (they had `upgradeOffers`) describe a
 * shop that no longer exists, so those runs get the current layout.
 */
export const withShopDefaults = (config: Partial<DeckShopConfig> | undefined): DeckShopConfig =>
  config && "upgradeOffers" in config ? DEFAULT_DECK_SHOP : { ...DEFAULT_DECK_SHOP, ...config };

function weightedPick<T>(rng: Rng, items: readonly T[], weight: (item: T) => number): T {
  const total = items.reduce((sum, item) => sum + weight(item), 0);
  let roll = rng.next() * total;
  for (const item of items) if ((roll -= weight(item)) < 0) return item;
  return items[items.length - 1]!;
}

const MODS: readonly UpgradeMod[] = ["gold", "glass", "wildcard"];

/** A common fragment, upgraded with probability `modChance`. */
function randomTile(rng: Rng, fragments: readonly [string, number][], modChance: number): TileSpec {
  const text = weightedFragment(rng, fragments);
  if (rng.next() >= modChance) return { text };
  const mod = rng.pick(MODS);
  return mod === "wildcard" ? { text, mod, wildIndex: rng.int(text.length) } : { text, mod };
}

export const tileSpecPrice = (spec: TileSpec, config: DeckShopConfig) =>
  config.tilePrice + (spec.mod && spec.mod !== "cursed" ? TILE_MOD_INFO[spec.mod].extraPrice : 0);

export const tileSpecChips = (spec: TileSpec) => tileChips({ id: 0, ...spec });

export function createDeckShop(opts: {
  seed: string;
  round: number;
  kindIndex: number;
  rerolls: number;
  ownedRelics: readonly string[];
  targets: readonly TargetEntry[];
  config?: Partial<DeckShopConfig>;
}): DeckShopState {
  const config = withShopDefaults(opts.config);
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
    const spec = randomTile(rng, fragments, config.tileModChance);
    if (offered.has(spec.text)) continue;
    offered.add(spec.text);
    offers.push({ kind: "tile", ...spec, price: tileSpecPrice(spec, config) });
  }

  for (let i = 0; i < config.packOffers; i++) offers.push({ kind: "pack", size: config.packSize, price: config.packPrice });
  for (const c of rng.shuffle(DECK_CONSUMABLES).slice(0, config.consumableOffers)) {
    offers.push({ kind: "consumable", id: c.id, price: c.price });
  }

  return {
    offers,
    rerolls: opts.rerolls,
    rerollCost: config.baseRerollCost + config.rerollCostStep * opts.rerolls,
    openPack: null,
  };
}

/** The tiles inside a pack; fixed by the seed, so reopening the same save shows the same pack. */
export function openTilePack(opts: {
  seed: string;
  round: number;
  kindIndex: number;
  rerolls: number;
  offerIndex: number;
  size: number;
  targets: readonly TargetEntry[];
  config?: Partial<DeckShopConfig>;
}): TileSpec[] {
  const config = withShopDefaults(opts.config);
  const rng = createRng(opts.seed, "pack", opts.round, opts.kindIndex, opts.rerolls, opts.offerIndex);
  const fragments = fragmentFrequency(opts.targets);
  const tiles: TileSpec[] = [];
  const seen = new Set<string>();
  while (tiles.length < opts.size) {
    const spec = randomTile(rng, fragments, config.packModChance);
    if (seen.has(spec.text)) continue;
    seen.add(spec.text);
    tiles.push(spec);
  }
  return tiles;
}
