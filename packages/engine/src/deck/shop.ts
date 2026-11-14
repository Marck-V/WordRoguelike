// The deck-mode shop: relics, individual tiles, a tile pack and a consumable.
// Every visit (and every reroll) draws a fresh set from large pools. Tiles can
// also be cut from the deck, but each cut costs more than the last for the
// rest of the run, so thinning competes with everything else for coins.
import type { Tile, TargetEntry, TileMod } from "../types";
import { RELICS, type Rarity } from "../relics";

/** Upgrades the shop sells; "cursed" is boss-only. */
export type UpgradeMod = Exclude<TileMod, "cursed">;
import { createRng, type Rng } from "../rng";
import { edgeFragmentFrequency, fragmentFrequency, heavyFragments, tilePoints, weightedFragment } from "./deck";

export type DeckConsumableId = "extra-play" | "extra-discard" | "mulligan" | "wider-hand" | "second-wind";

export const DECK_CONSUMABLES: readonly { id: DeckConsumableId; name: string; description: string; price: number }[] = [
  { id: "extra-play", name: "Extra play", description: "+1 play this level.", price: 4 },
  { id: "extra-discard", name: "Extra discard", description: "+1 discard this level.", price: 2 },
  { id: "mulligan", name: "Mulligan", description: "Swap your whole hand for new tiles without using a discard.", price: 3 },
  { id: "wider-hand", name: "Wider hand", description: "+2 hand size this level, and draw 2 tiles now.", price: 3 },
  { id: "second-wind", name: "Second wind", description: "+1 play and +1 discard this level.", price: 5 },
];

/** What an upgraded tile does, and what the upgrade adds to its price. */
export const TILE_MOD_INFO: Readonly<Record<UpgradeMod, { name: string; description: string; extraPrice: number }>> = {
  gold: { name: "Gold", description: "Its points count double.", extraPrice: 2 },
  glass: { name: "Glass", description: "+6 bonus, but it has a 50% chance to break when played.", extraPrice: 1 },
  wildcard: { name: "Wild", description: "Becomes any letters you need, but its letters score 0.", extraPrice: 4 },
};

export type PackId = "standard" | "beginnings" | "endings" | "upgraded" | "heavy";

export interface PackDef {
  id: PackId;
  name: string;
  description: string;
  price: number;
  /** Tiles shown when opened; the player keeps one. */
  size: number;
  /** Chance each tile comes upgraded. */
  modChance: number;
  /** How likely the shop is to offer this pack, relative to the others. */
  weight: number;
}

export const PACKS: readonly PackDef[] = [
  { id: "standard", name: "Tile pack", description: "4 common tiles, often upgraded.", price: 4, size: 4, modChance: 0.5, weight: 3 },
  { id: "beginnings", name: "Beginnings pack", description: "4 tiles that start words, like re-, con- or un-.", price: 4, size: 4, modChance: 0.25, weight: 2 },
  { id: "endings", name: "Endings pack", description: "4 tiles that end words, like -ing, -ed or -tion.", price: 4, size: 4, modChance: 0.25, weight: 2 },
  { id: "upgraded", name: "Upgrade pack", description: "4 upgraded tiles: gold, glass or wild.", price: 6, size: 4, modChance: 1, weight: 2 },
  { id: "heavy", name: "Heavy pack", description: "4 tiles worth 6 or more points each.", price: 5, size: 4, modChance: 0.25, weight: 2 },
];

/** A pack by id. Offers saved before pack types existed have no id and are standard packs. */
export function getPack(id?: PackId): PackDef {
  return PACKS.find((p) => p.id === id) ?? PACKS[0]!;
}

/** A tile not yet in the deck; it gets an id when added. */
export type TileSpec = Omit<Tile, "id">;

export type DeckShopOffer =
  | { kind: "relic"; id: string; price: number }
  /** One tile for the deck, possibly upgraded. */
  | ({ kind: "tile"; price: number } & TileSpec)
  /** Opens to show several tiles; the player keeps one. */
  | { kind: "pack"; id: PackId; size: number; price: number }
  | { kind: "consumable"; id: DeckConsumableId; price: number };

export interface DeckShopState {
  /** Null once bought. */
  offers: (DeckShopOffer | null)[];
  rerolls: number;
  rerollCost: number;
  /** Tiles shown by an opened pack, waiting for the player to pick one or skip. */
  openPack: TileSpec[] | null;
  /** Which pack is open. Missing on shops saved before pack types existed. */
  openPackId?: PackId | null;
  /** Coins relics paid on arrival (e.g. Piggy Bank), for the shop to show. */
  arrivalCoins?: number;
}

export interface DeckShopConfig {
  relicOffers: number;
  tileOffers: number;
  packOffers: number;
  consumableOffers: number;
  tilePrice: number;
  /** Chance an individual tile offer comes upgraded. */
  tileModChance: number;
  baseRerollCost: number;
  rerollCostStep: number;
  relicSlots: number;
  consumableSlots: number;
  rarityWeights: Record<Rarity, number>;
  /** Price of the run's first tile cut. */
  removeBaseCost: number;
  /** Each cut makes every later cut this much dearer, for the rest of the run. */
  removeCostStep: number;
  /** Cuts stop once the deck is this small. */
  minDeckSize: number;
}

export const DEFAULT_DECK_SHOP: DeckShopConfig = {
  relicOffers: 2,
  tileOffers: 3,
  packOffers: 1,
  consumableOffers: 1,
  tilePrice: 2,
  tileModChance: 0.2,
  baseRerollCost: 2,
  rerollCostStep: 1,
  relicSlots: 5,
  consumableSlots: 2,
  rarityWeights: { common: 6, uncommon: 3, rare: 1 },
  removeBaseCost: 4,
  removeCostStep: 4,
  minDeckSize: 20,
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
const NO_WILD: readonly UpgradeMod[] = ["gold", "glass"];

/** A fragment from `fragments`, upgraded with probability `modChance`. */
function randomTile(rng: Rng, fragments: readonly [string, number][], modChance: number, mods = MODS): TileSpec {
  const text = weightedFragment(rng, fragments);
  if (rng.next() >= modChance) return { text };
  return { text, mod: rng.pick(mods) };
}

export const tileSpecPrice = (spec: TileSpec, config: DeckShopConfig) =>
  config.tilePrice + (spec.mod && spec.mod !== "cursed" ? TILE_MOD_INFO[spec.mod].extraPrice : 0);

export const tileSpecPoints = (spec: TileSpec) => tilePoints({ id: 0, ...spec });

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

  let pool = RELICS.filter((r) => !opts.ownedRelics.includes(r.id));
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

  // Packs and consumables come from their own pools, so they change each visit like everything else.
  let packPool = PACKS;
  for (let i = 0; i < config.packOffers && packPool.length > 0; i++) {
    const pack = weightedPick(rng, packPool, (p) => p.weight);
    packPool = packPool.filter((p) => p !== pack);
    offers.push({ kind: "pack", id: pack.id, size: pack.size, price: pack.price });
  }
  for (const c of rng.shuffle(DECK_CONSUMABLES).slice(0, config.consumableOffers)) {
    offers.push({ kind: "consumable", id: c.id, price: c.price });
  }

  return {
    offers,
    rerolls: opts.rerolls,
    rerollCost: config.baseRerollCost + config.rerollCostStep * opts.rerolls,
    openPack: null,
    openPackId: null,
  };
}

/** The fragments a pack type draws its tiles from. */
function packSource(id: PackId, targets: readonly TargetEntry[]): [string, number][] {
  switch (id) {
    case "beginnings":
      return edgeFragmentFrequency(targets, "start");
    case "endings":
      return edgeFragmentFrequency(targets, "end");
    case "heavy":
      return heavyFragments(targets);
    case "standard":
    case "upgraded":
      return fragmentFrequency(targets);
  }
}

/** The tiles inside a pack; fixed by the seed, so reopening the same save shows the same pack. */
export function openTilePack(opts: {
  seed: string;
  round: number;
  kindIndex: number;
  rerolls: number;
  offerIndex: number;
  /** Missing on offers saved before pack types existed. */
  packId?: PackId;
  targets: readonly TargetEntry[];
}): TileSpec[] {
  const pack = getPack(opts.packId);
  const rng = createRng(opts.seed, "pack", opts.round, opts.kindIndex, opts.rerolls, opts.offerIndex);
  const fragments = packSource(pack.id, opts.targets);
  const tiles: TileSpec[] = [];
  const seen = new Set<string>();
  for (let guard = 0; tiles.length < pack.size && guard < 500; guard++) {
    // Heavy tiles are there for their points, which a wild tile would throw away.
    const spec = randomTile(rng, fragments, pack.modChance, pack.id === "heavy" ? NO_WILD : MODS);
    if (seen.has(spec.text)) continue;
    seen.add(spec.text);
    tiles.push(spec);
  }
  return tiles;
}
