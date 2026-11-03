"use client";

import { useState } from "react";
import {
  bossForRound,
  bossRule,
  DECK_CONSUMABLES,
  DECK_UPGRADES,
  deckSellPrice,
  getBoss,
  getRelic,
  LEVEL_KINDS,
  tileChips,
  type DeckRunAction,
  type DeckRunState,
  type DeckShopOffer,
  type Tile,
} from "@wr/engine";
import { ConsumableBar, RARITY_STYLE, RelicBar } from "./Inventory";
import { ActionButton, MOD_STYLE, TileText } from "./LevelView";

const NO_TRIGGERS = new Set<string>();

/** A shop action waiting for the player to pick a deck tile. */
type Picking = { kind: "upgrade"; index: number; name: string } | { kind: "remove" } | null;

function describe(offer: DeckShopOffer) {
  switch (offer.kind) {
    case "relic": {
      const r = getRelic(offer.id);
      return { title: r.name, body: r.description, tag: r.rarity, style: RARITY_STYLE[r.rarity] };
    }
    case "tile":
      return {
        title: offer.text,
        body: `Add "${offer.text}" (${tileChips({ id: 0, text: offer.text })} chips) to your deck.`,
        tag: "new tile",
        style: "border-tile-border",
      };
    case "upgrade": {
      const u = DECK_UPGRADES.find((x) => x.id === offer.id)!;
      return { title: u.name, body: u.description, tag: "upgrade", style: "border-amber-500/60" };
    }
    case "consumable": {
      const c = DECK_CONSUMABLES.find((x) => x.id === offer.id)!;
      return { title: c.name, body: c.description, tag: "consumable", style: "border-accent/50" };
    }
  }
}

export function DeckShopView({ run, act }: { run: DeckRunState; act(action: DeckRunAction): void }) {
  const shop = run.shop!;
  const { relicSlots, consumableSlots, minDeckSize } = run.config.shop;
  const [picking, setPicking] = useState<Picking>(null);

  const blocked = (offer: DeckShopOffer): string | null => {
    if (offer.price > run.currency) return "Not enough coins";
    if (offer.kind === "relic" && run.relics.length >= relicSlots) return "Relic slots full";
    if (offer.kind === "consumable" && run.consumables.length >= consumableSlots) return "Hands full";
    return null;
  };

  const buy = (offer: DeckShopOffer, index: number) => {
    if (offer.kind === "upgrade") {
      setPicking({ kind: "upgrade", index, name: DECK_UPGRADES.find((u) => u.id === offer.id)!.name });
    } else act({ type: "buy", index });
  };

  const onPickTile = (tile: Tile) => {
    if (!picking) return;
    if (picking.kind === "upgrade") act({ type: "buy", index: picking.index, tileId: tile.id });
    else act({ type: "remove-tile", tileId: tile.id });
    setPicking(null);
  };

  const canRemove = run.deck.length > minDeckSize && shop.removeCost <= run.currency;
  const nextIsBoss = run.kindIndex === LEVEL_KINDS.length - 2;

  return (
    <section className="flex flex-col gap-4" aria-label="Shop">
      <div className="flex items-baseline justify-between">
        <h2 className="text-2xl font-bold">Shop</h2>
        <span className="text-sm text-muted">Coins carry over between levels</span>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        {shop.offers.map((offer, i) => {
          if (!offer) {
            return (
              <div key={i} className="grid min-h-28 place-items-center rounded-xl border border-dashed border-tile-border text-sm text-muted">
                Sold
              </div>
            );
          }
          const info = describe(offer);
          const reason = blocked(offer);
          return (
            <div key={i} className={`flex flex-col gap-1 rounded-xl border-2 bg-surface p-3 ${info.style}`}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-semibold">{info.title}</span>
                <span className="text-[10px] uppercase tracking-wide text-muted">{info.tag}</span>
              </div>
              <p className="flex-1 text-sm text-muted">{info.body}</p>
              <button
                onClick={() => buy(offer, i)}
                disabled={reason !== null || picking !== null}
                className="mt-1 h-9 rounded-lg bg-accent font-semibold text-white disabled:bg-surface-2 disabled:text-muted"
              >
                {reason ?? `${offer.kind === "upgrade" ? "Choose a tile" : "Buy"} ◎${offer.price}`}
              </button>
            </div>
          );
        })}
      </div>

      {nextIsBoss && (
        <div className="rounded-xl border-2 border-bad/50 bg-bad/10 px-4 py-3 text-sm">
          <span className="font-bold text-bad">Up next — Boss: {getBoss(bossForRound(run.seed, run.round)).name}.</span>{" "}
          {bossRule(bossForRound(run.seed, run.round), "deck").description}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <ActionButton onClick={() => act({ type: "reroll-shop" })} disabled={shop.rerollCost > run.currency || picking !== null}>
          Reroll ◎{shop.rerollCost}
        </ActionButton>
        <ActionButton onClick={() => setPicking({ kind: "remove" })} disabled={!canRemove || picking !== null}>
          Remove a tile ◎{shop.removeCost}
        </ActionButton>
        <div className="flex-1" />
        <ActionButton onClick={() => act({ type: "leave-shop" })} disabled={picking !== null} primary>
          Next level →
        </ActionButton>
      </div>

      <DeckGrid deck={run.deck} picking={picking} onPick={onPickTile} onCancel={() => setPicking(null)} />

      <div className="flex flex-col gap-2 rounded-xl bg-surface p-3">
        <h3 className="text-xs uppercase tracking-wide text-muted">
          Your relics ({run.relics.length}/{relicSlots})
        </h3>
        <RelicBar
          relics={run.relics}
          slots={relicSlots}
          triggered={NO_TRIGGERS}
          triggerKey={0}
          onSell={(index) => act({ type: "sell-relic", index })}
          sellPrice={deckSellPrice}
        />
        <h3 className="mt-2 text-xs uppercase tracking-wide text-muted">Consumables</h3>
        <ConsumableBar items={run.consumables} slots={consumableSlots} />
      </div>
    </section>
  );
}

interface DeckGridProps {
  deck: Tile[];
  picking: Picking;
  onPick(tile: Tile): void;
  onCancel(): void;
}

/** The whole deck, sorted; clickable while an upgrade or removal is waiting for a tile. */
function DeckGrid({ deck, picking, onPick, onCancel }: DeckGridProps) {
  const sorted = deck.slice().sort((a, b) => a.text.localeCompare(b.text) || a.id - b.id);
  const prompt =
    picking?.kind === "upgrade" ? `Choose a tile for ${picking.name}` : picking?.kind === "remove" ? "Choose a tile to remove" : null;
  return (
    <section
      aria-label="Your deck"
      className={`flex flex-col gap-2 rounded-xl p-3 ${prompt ? "bg-accent-soft ring-2 ring-accent" : "bg-surface"}`}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs uppercase tracking-wide text-muted">
          {prompt ?? `Your deck (${deck.length} tiles)`}
        </h3>
        {prompt && (
          <button onClick={onCancel} className="text-sm text-muted underline-offset-2 hover:underline">
            Cancel
          </button>
        )}
      </div>
      <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-8">
        {sorted.map((tile) => (
          <button
            key={tile.id}
            onClick={() => onPick(tile)}
            disabled={!prompt}
            aria-label={`${tile.text}, ${tileChips(tile)} chips${tile.mod ? `, ${tile.mod}` : ""}`}
            className={`relative h-10 rounded-md border-2 text-sm font-semibold disabled:cursor-default ${
              tile.mod ? MOD_STYLE[tile.mod] : "border-tile-border bg-tile"
            } ${prompt ? "hover:border-accent" : ""}`}
          >
            <TileText tile={tile} />
            <span className="absolute bottom-0 right-0.5 text-[9px] font-medium text-muted">{tileChips(tile)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
