"use client";

import {
  bossForRound,
  CONSUMABLES,
  getBoss,
  getRelic,
  LEVEL_KINDS,
  type BossDef,
  sellPrice,
  TILE_UPGRADES,
  type RunAction,
  type RunState,
  type ShopOffer,
} from "@wr/engine";
import { ConsumableBar, RARITY_STYLE, RelicBar } from "./Inventory";
import { ActionButton } from "./LevelView";

const NO_TRIGGERS = new Set<string>();

function describe(offer: ShopOffer) {
  switch (offer.kind) {
    case "relic": {
      const r = getRelic(offer.id);
      return { title: r.name, body: r.description, tag: r.rarity, style: RARITY_STYLE[r.rarity] };
    }
    case "tile": {
      const t = TILE_UPGRADES.find((x) => x.id === offer.id)!;
      return { title: t.name, body: t.description, tag: "tile upgrade", style: "border-amber-500/60" };
    }
    case "consumable": {
      const c = CONSUMABLES.find((x) => x.id === offer.id)!;
      return { title: c.name, body: c.description, tag: "consumable", style: "border-accent/50" };
    }
  }
}

function NextBoss({ boss }: { boss: BossDef }) {
  return (
    <div className="rounded-xl border-2 border-bad/50 bg-bad/10 px-4 py-3 text-sm">
      <span className="font-bold text-bad">Up next — Boss: {boss.name}.</span> {boss.description}
    </div>
  );
}

export function ShopView({ run, act }: { run: RunState; act(action: RunAction): void }) {
  const shop = run.shop!;
  const { relicSlots, consumableSlots } = run.config.shop;

  const blocked = (offer: ShopOffer): string | null => {
    if (offer.price > run.currency) return "Not enough coins";
    if (offer.kind === "relic" && run.relics.length >= relicSlots) return "Relic slots full";
    if (offer.kind === "consumable" && run.consumables.length >= consumableSlots) return "Hands full";
    return null;
  };

  const upgrades = Object.entries(run.tileUpgrades).filter(([, n]) => n > 0);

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
              <div
                key={i}
                className="grid min-h-28 place-items-center rounded-xl border border-dashed border-tile-border text-sm text-muted"
              >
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
                onClick={() => act({ type: "buy", index: i })}
                disabled={reason !== null}
                className="mt-1 h-9 rounded-lg bg-accent font-semibold text-white disabled:bg-surface-2 disabled:text-muted"
              >
                {reason ?? `Buy ◎${offer.price}`}
              </button>
            </div>
          );
        })}
      </div>

      {run.kindIndex === LEVEL_KINDS.length - 2 && <NextBoss boss={getBoss(bossForRound(run.seed, run.round))} />}

      <div className="flex gap-2">
        <ActionButton onClick={() => act({ type: "reroll-shop" })} disabled={shop.rerollCost > run.currency}>
          Reroll ◎{shop.rerollCost}
        </ActionButton>
        <div className="flex-1" />
        <ActionButton onClick={() => act({ type: "leave-shop" })} primary>
          Next level →
        </ActionButton>
      </div>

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
          sellPrice={sellPrice}
        />
        <h3 className="mt-2 text-xs uppercase tracking-wide text-muted">Consumables</h3>
        <ConsumableBar items={run.consumables} slots={consumableSlots} />
        {upgrades.length > 0 && (
          <p className="mt-2 text-sm text-muted">
            Tile upgrades on future boards: {upgrades.map(([mod, n]) => `${n} ${mod}`).join(", ")}
          </p>
        )}
      </div>
    </section>
  );
}
