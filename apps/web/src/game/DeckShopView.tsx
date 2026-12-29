"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  bossForRound,
  DECK_CONSUMABLES,
  deckRemoveCost,
  deckSellPrice,
  getBoss,
  getPack,
  getRelic,
  LEVEL_KINDS,
  removeBlocked,
  TILE_MOD_INFO,
  tilePoints,
  tileSpecPoints,
  withShopDefaults,
  type DeckRunAction,
  type DeckRunState,
  type DeckShopOffer,
  type Tile,
  type TileSpec,
} from "@wr/engine";
import { ConsumableBar, RARITY_STYLE, RelicBar } from "./Inventory";
import { ActionButton, MOD_STYLE, TileText } from "./shared";
import { Icon } from "./Icon";

/** "Gold: Its points count double." for upgraded tiles, nothing for plain ones. */
function modLine(spec: TileSpec) {
  if (!spec.mod || spec.mod === "cursed") return null;
  const info = TILE_MOD_INFO[spec.mod];
  return `${info.name}: ${info.description}`;
}

/** A tile drawn as it would appear in a hand. */
function TileFace({ spec, size = "md" }: { spec: TileSpec; size?: "sm" | "md" }) {
  const tile = { id: -1, ...spec };
  return (
    <span
      className={`relative inline-grid place-items-center rounded-lg border-2 font-semibold ${
        size === "md" ? "h-14 min-w-16 px-3 text-lg" : "h-10 min-w-12 px-2 text-sm"
      } ${spec.mod ? MOD_STYLE[spec.mod] : "border-tile-border bg-tile"}`}
    >
      <TileText tile={tile} />
      <span className="absolute bottom-0 right-1 text-[10px] font-medium text-muted">{tileSpecPoints(spec)}</span>
    </span>
  );
}

function OfferBody({ offer }: { offer: DeckShopOffer }) {
  switch (offer.kind) {
    case "relic": {
      const r = getRelic(offer.id);
      return <Body title={<><Icon name={{ relic: r.id }} /> {r.name}</>} tag={r.rarity} text={r.description} />;
    }
    case "tile":
      // Stacked so three fit across a phone.
      return (
        <div className="flex flex-col items-center gap-1.5 text-center">
          <TileFace spec={offer} />
          <div className="text-[10px] uppercase tracking-wide text-muted">{tileSpecPoints(offer)} points</div>
          <p className="min-h-8 text-[11px] leading-tight text-muted">{modLine(offer) ?? "Plain tile"}</p>
        </div>
      );
    case "pack": {
      const p = getPack(offer.id);
      return <Body title={p.name} tag="pack" text={`${p.description} Keep one of them.`} />;
    }
    case "consumable": {
      const c = DECK_CONSUMABLES.find((x) => x.id === offer.id)!;
      return <Body title={c.name} tag="consumable" text={c.description} />;
    }
  }
}

function Body({ title, tag, text }: { title: React.ReactNode; tag: string; text: string }) {
  return (
    <>
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-semibold">{title}</span>
        <span className="text-[10px] uppercase tracking-wide text-muted">{tag}</span>
      </div>
      <p className="text-sm text-muted">{text}</p>
    </>
  );
}

function offerStyle(offer: DeckShopOffer) {
  if (offer.kind === "relic") return RARITY_STYLE[getRelic(offer.id).rarity];
  if (offer.kind === "pack") return "border-violet-500/60";
  if (offer.kind === "consumable") return "border-accent/50";
  return "border-tile-border";
}

/** A labelled divider that starts a section of the shop. */
function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">{children}</h3>
      <div className="h-px flex-1 bg-tile-border" />
    </div>
  );
}

type Slot = { offer: DeckShopOffer | null; index: number };

type Purchase = { label: string; from: DOMRect; target: "deck" | "items"; key: number };

export function DeckShopView({ run, act }: { run: DeckRunState; act(action: DeckRunAction): void }) {
  const shop = run.shop!;
  const { relicSlots, consumableSlots } = run.config.shop;
  const layout = withShopDefaults(run.config.shop);
  const pack = shop.openPack;
  const reduced = useReducedMotion();
  const deck = useRef<HTMLDivElement>(null);
  const items = useRef<HTMLDivElement>(null);
  const [purchase, setPurchase] = useState<Purchase | null>(null);
  const purchaseKey = useRef(0);

  function collect(el: HTMLElement, label: string, target: Purchase["target"]) {
    if (!reduced) setPurchase({ label, target, from: el.getBoundingClientRect(), key: ++purchaseKey.current });
  }

  // Measure after the pack closes, when the inventory is back in its final position.
  const flight = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (!purchase || !flight.current) return;
    const target = (purchase.target === "deck" ? deck : items).current!;
    const to = target.getBoundingClientRect();
    const from = purchase.from;
    const x = from.left + from.width / 2;
    const y = from.top + from.height / 2;
    const dx = to.left + to.width / 2 - x;
    const dy = Math.min(window.innerHeight - 12, to.top + 24) - y;
    const animation = flight.current.animate(
      [{ transform: "translate(-50%, -50%)" },
       { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(.4)`, opacity: 0 }],
      { duration: 420, easing: "ease-in", fill: "forwards" },
    );
    animation.onfinish = () => {
      target.animate(
        [{ boxShadow: "0 0 0 2px var(--accent)" }, { boxShadow: "0 0 0 5px transparent" }],
        { duration: 300, easing: "ease-out" },
      );
      setPurchase(null);
    };
    return () => animation.cancel();
  }, [purchase]);

  const blocked = (offer: DeckShopOffer): string | null => {
    if (offer.price > run.currency) return `Need ◎${offer.price}`;
    if (offer.kind === "relic" && run.relics.length >= relicSlots) return "Slots full";
    if (offer.kind === "consumable" && run.consumables.length >= consumableSlots) return "Hands full";
    return null;
  };

  // Offers are generated in order: relics, then tiles, then the pack and consumable.
  // Slots keep their position once sold, so each section is a fixed range.
  const slots: Slot[] = shop.offers.map((offer, index) => ({ offer, index }));
  const tilesFrom = layout.relicOffers;
  const extrasFrom = tilesFrom + layout.tileOffers;
  const relicSlotsRow = slots.slice(0, tilesFrom);
  const tileSlotsRow = slots.slice(tilesFrom, extrasFrom);
  const extraSlotsRow = slots.slice(extrasFrom);

  const renderSlot = ({ offer, index }: Slot) => {
    if (!offer) {
      return (
        <div key={index} className="grid min-h-24 place-items-center rounded-xl border border-dashed border-tile-border text-sm text-muted">
          Sold
        </div>
      );
    }
    const reason = blocked(offer);
    return (
      <motion.div
        key={`${shop.rerolls}-${index}`}
        initial={reduced || !shop.rerolls ? false : { opacity: 0, x: 12 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.2, delay: index * 0.04 }}
        className={`flex flex-col justify-between gap-2 rounded-xl border-2 bg-surface ${offer.kind === "tile" ? "p-2" : "p-3"} ${offerStyle(offer)}`}
      >
        <OfferBody offer={offer} />
        <button
          onClick={(event) => {
            const el = event.currentTarget.parentElement!;
            if (offer.kind === "tile") collect(el, tileName(offer), "deck");
            if (offer.kind === "relic") collect(el, getRelic(offer.id).name, "items");
            if (offer.kind === "consumable") collect(el, DECK_CONSUMABLES.find(c => c.id === offer.id)!.name, "items");
            act({ type: "buy", index });
          }}
          disabled={reason !== null || pack !== null}
          className="h-9 rounded-lg bg-accent px-1 text-sm font-semibold text-white disabled:bg-surface-2 disabled:text-muted"
        >
          {reason ?? `${offer.kind === "pack" ? "Open" : "Buy"} ◎${offer.price}`}
        </button>
      </motion.div>
    );
  };

  const nextIsBoss = run.kindIndex === LEVEL_KINDS.length - 2;
  const nextBoss = nextIsBoss ? bossForRound(run.seed, run.round, run.config.excludedBosses) : null;

  return (
    <section className="level-entry flex flex-col gap-4" aria-label="Shop">
      {purchase && (
        <span key={purchase.key} ref={flight} aria-hidden
          style={{ left: purchase.from.left + purchase.from.width / 2, top: purchase.from.top + purchase.from.height / 2 }}
          className="pointer-events-none fixed z-40 rounded-lg border-2 border-tile-border bg-tile px-3 py-2 font-semibold shadow-md">
          {purchase.label}
        </span>
      )}
      <div className="flex items-baseline justify-between">
        <h2 className="text-2xl font-bold">Shop</h2>
        <span className="text-sm text-muted">Every tile you add makes the rest rarer to draw</span>
      </div>

      {(shop.arrivalCoins ?? 0) > 0 && (
        <p className="rounded-lg bg-good/15 px-3 py-2 text-sm">
          Your relics paid <b>◎{shop.arrivalCoins}</b> when you arrived.
        </p>
      )}

      {pack && (
        <PackChoice
          name={getPack(shop.openPackId ?? undefined).name}
          pack={pack}
          onPick={(index, el) => {
            collect(el, tileName(pack[index]!), "deck");
            act({ type: "pick-pack-tile", index });
          }}
          onSkip={() => act({ type: "skip-pack" })}
        />
      )}

      <div className={`flex flex-col gap-3 ${pack ? "pointer-events-none opacity-40" : ""}`} inert={!!pack}>
        <SectionLabel>Relics</SectionLabel>
        <div className="grid grid-cols-2 gap-2">{relicSlotsRow.map(renderSlot)}</div>

        <SectionLabel>Tiles</SectionLabel>
        <div className="grid grid-cols-3 gap-2">{tileSlotsRow.map(renderSlot)}</div>

        <SectionLabel>Packs &amp; consumables</SectionLabel>
        <div className="grid grid-cols-2 gap-2">{extraSlotsRow.map(renderSlot)}</div>
      </div>

      {nextBoss && (
        <div className="rounded-xl border-2 border-bad/50 bg-bad/10 px-4 py-3 text-sm">
          <span className="font-bold text-bad">Up next — Boss: {getBoss(nextBoss).name}.</span> {getBoss(nextBoss).description}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <ActionButton onClick={() => act({ type: "reroll-shop" })} disabled={shop.rerollCost > run.currency || pack !== null}>
          Reroll shop ◎{shop.rerollCost}
        </ActionButton>
        <span className="text-xs text-muted">+1 coin each reroll</span>
        <div className="flex-1" />
        <ActionButton onClick={() => act({ type: "leave-shop" })} disabled={pack !== null} primary>
          Next level →
        </ActionButton>
      </div>

      <div ref={deck} className="rounded-xl">
        <DeckList run={run} cutting={pack === null} onCut={(tileId) => act({ type: "remove-tile", tileId })} />
      </div>

      <div ref={items} className="flex flex-col gap-2 rounded-xl bg-surface p-3">
        <h3 className="text-xs uppercase tracking-wide text-muted">
          Your relics ({run.relics.length}/{relicSlots})
        </h3>
        <RelicBar
          relics={run.relics}
          slots={relicSlots}
          onSell={(index) => act({ type: "sell-relic", index })}
          sellPrice={deckSellPrice}
          currency={run.currency}
        />
        <h3 className="mt-2 text-xs uppercase tracking-wide text-muted">Consumables</h3>
        <ConsumableBar items={run.consumables} slots={consumableSlots} />
      </div>
    </section>
  );
}

const tileName = (tile: TileSpec) => tile.mod === "wildcard" ? "?".repeat(tile.text.length) : tile.text;

function PackChoice({ name, pack, onPick, onSkip }: {
  name: string;
  pack: TileSpec[];
  onPick(index: number, el: HTMLElement): void;
  onSkip(): void;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const panel = useRef<HTMLElement>(null);
  const reduced = useReducedMotion();
  useLayoutEffect(() => {
    panel.current?.scrollIntoView({ block: "nearest", behavior: reduced ? "instant" : "smooth" });
    panel.current?.focus({ preventScroll: true });
  }, [reduced]);
  return (
    <section
      ref={panel}
      tabIndex={-1}
      className="flex scroll-mt-28 flex-col gap-3 rounded-xl border-2 border-violet-500/60 bg-violet-500/10 p-4"
      aria-label={name}
    >
      <h3 className="font-bold">{name} · Keep one</h3>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {pack.map((spec, i) => (
          <button
            key={i}
            onClick={() => setPicked(i)}
            aria-pressed={picked === i}
            aria-label={`Select ${tileName(spec)}, ${tileSpecPoints(spec)} points${spec.mod ? ", " + spec.mod : ""}`}
            className={`relative rounded-lg focus-visible:outline-2 focus-visible:outline-accent ${
              picked === i ? "ring-2 ring-good" : "hover:ring-2 hover:ring-accent"
            }`}
          >
            <span aria-hidden className="flip-back absolute inset-0 grid place-items-center rounded-lg border-2 border-tile-border bg-surface-2 text-xl font-bold text-muted"
              style={{ animationDelay: `${i * 150}ms` }}>?</span>
            <span className="flip-front flex flex-col items-center gap-1 rounded-lg bg-surface p-2"
              style={{ animationDelay: `${140 + i * 150}ms` }}>
              <TileFace spec={spec} />
              <span className="min-h-8 text-center text-[11px] text-muted">{modLine(spec) ?? "Plain tile"}</span>
            </span>
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <ActionButton onClick={onSkip}>Skip</ActionButton>
        <ActionButton primary disabled={picked === null} onClick={() => {
          const tile = panel.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
          if (tile && picked !== null) onPick(picked, tile);
        }}>
          {picked === null ? "Keep tile" : `Keep ${tileName(pack[picked]!)}`}
        </ActionButton>
      </div>
    </section>
  );
}

const tileLabel = (tile: Tile) =>
  `${tile.mod === "wildcard" ? `${tile.text.length}-letter wild tile` : tile.text}, ${tilePoints(tile)} points${tile.mod ? `, ${tile.mod}` : ""}`;

/**
 * The whole deck, sorted, so players can see what an addition would dilute.
 * Also where tiles get cut: pick one, then confirm. Each cut makes the next dearer for the rest of the run.
 */
function DeckList({ run, cutting, onCut }: { run: DeckRunState; cutting: boolean; onCut(tileId: number): void }) {
  const [picked, setPicked] = useState<number | null>(null);
  const sorted = run.deck.slice().sort((a, b) => a.text.localeCompare(b.text) || a.id - b.id);
  const cost = deckRemoveCost(run);
  const step = withShopDefaults(run.config.shop).removeCostStep;
  const blocked = removeBlocked(run);
  const canCut = cutting && blocked === null;
  const pickedTile = run.deck.find((t) => t.id === picked) ?? null;

  return (
    <details className="rounded-xl bg-surface p-3">
      <summary className="cursor-pointer text-xs uppercase tracking-wide text-muted">
        Your deck ({run.deck.length} tiles) · cut a tile ◎{cost}
      </summary>
      <p className="mt-2 text-xs text-muted">
        {blocked === "deck-too-small"
          ? `Your deck is at the ${withShopDefaults(run.config.shop).minDeckSize}-tile minimum.`
          : `Pick a tile to cut it for good. Each cut costs ◎${step} more than the last, for the rest of the run.`}
      </p>
      {pickedTile && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border-2 border-bad/50 bg-bad/10 p-2 text-sm">
          <span className="flex-1">
            Cut <b>{pickedTile.mod === "wildcard" ? "this wild tile" : pickedTile.text.toUpperCase()}</b> for ◎{cost}? The next cut will cost ◎{cost + step}.
          </span>
          <ActionButton onClick={() => setPicked(null)}>Keep</ActionButton>
          <button
            type="button"
            onClick={() => {
              onCut(pickedTile.id);
              setPicked(null);
            }}
            disabled={!canCut}
            className="h-11 rounded-lg bg-bad px-4 font-semibold text-white disabled:opacity-40"
          >
            {blocked === "too-expensive" ? `Need ◎${cost}` : `Cut ◎${cost}`}
          </button>
        </div>
      )}
      <div className="mt-2 grid grid-cols-6 gap-1.5 sm:grid-cols-8">
        {sorted.map((tile) => (
          <button
            key={tile.id}
            type="button"
            onClick={() => setPicked(tile.id === picked ? null : tile.id)}
            disabled={!cutting || blocked === "deck-too-small"}
            aria-label={`${tileLabel(tile)}. Pick to cut.`}
            aria-pressed={tile.id === picked}
            className={`relative grid h-10 place-items-center rounded-md border-2 text-sm font-semibold disabled:cursor-default ${
              tile.mod ? MOD_STYLE[tile.mod] : "border-tile-border bg-tile"
            } ${tile.id === picked ? "ring-2 ring-bad" : "enabled:hover:border-bad"}`}
          >
            <TileText tile={tile} />
            <span className="absolute bottom-0 right-0.5 text-[9px] font-medium text-muted">{tilePoints(tile)}</span>
          </button>
        ))}
      </div>
    </details>
  );
}
