// Shop items other than relics: tile upgrades (applied to future boards) and
// consumables (held, then used during a level).
import type { Rng } from "./rng";
import type { Board, TileMod } from "./board/types";

/** Mods the shop sells; "cursed" is boss-only. */
export type UpgradeMod = Exclude<TileMod, "cursed">;

export interface ItemDef<Id extends string = string> {
  id: Id;
  name: string;
  description: string;
  price: number;
}

/** Bonus points a glass tile adds before it breaks. */
export const GLASS_BONUS = 6;

export const TILE_UPGRADES: readonly ItemDef<UpgradeMod>[] = [
  { id: "gold", name: "Gold tile", description: "Future boards get one more gold tile. Gold tiles double base points.", price: 4 },
  { id: "glass", name: "Glass tile", description: `Future boards get one more glass tile. Glass adds +${GLASS_BONUS} bonus, then breaks.`, price: 3 },
  { id: "wildcard", name: "Wildcard tile", description: "Future boards get one more wildcard tile. One of its letters matches any letter.", price: 5 },
];

export type ConsumableId = "extra-submission" | "reroll-board" | "reveal";

export const CONSUMABLES: readonly ItemDef<ConsumableId>[] = [
  { id: "extra-submission", name: "Extra submission", description: "+1 submission this level.", price: 3 },
  { id: "reroll-board", name: "Board reroll", description: "Swap this board for a new one. Score and found words stay.", price: 3 },
  { id: "reveal", name: "Reveal", description: "Highlights the first tile of a hidden word you haven't found.", price: 2 },
];

export type TileUpgrades = Record<UpgradeMod, number>;

export const NO_TILE_UPGRADES: TileUpgrades = { gold: 0, glass: 0, wildcard: 0 };

/** Gives distinct random tiles the run's upgrades, in a fixed mod order. */
export function applyTileMods(board: Board, upgrades: TileUpgrades, rng: Rng): Board {
  const free = rng.shuffle(board.tiles.map((t) => t.id));
  const tiles = board.tiles.map((t) => ({ ...t }));
  for (const mod of ["gold", "glass", "wildcard"] as const) {
    for (let i = 0; i < upgrades[mod] && free.length > 0; i++) {
      const tile = tiles[free.pop()!]!;
      tile.mod = mod;
      if (mod === "wildcard") tile.wildIndex = rng.int(tile.text.length);
    }
  }
  return { ...board, tiles };
}
