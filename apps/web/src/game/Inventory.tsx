"use client";

import { CONSUMABLES, DECK_CONSUMABLES, getRelic, type Rarity, type ScoreStep } from "@wr/engine";

export const RARITY_STYLE: Record<Rarity, string> = {
  common: "border-tile-border",
  uncommon: "border-sky-500/60",
  rare: "border-fuchsia-500/70",
};

/** Looks up a board or deck consumable by id. */
const consumable = (id: string) => [...CONSUMABLES, ...DECK_CONSUMABLES].find((c) => c.id === id)!;

const SOURCE_LABEL: Record<string, string> = {
  gold: "Gold",
  glass: "Glass",
  cursed: "Cursed",
  hidden: "Hidden word",
  boss: "Boss",
};

/** Human label for a score step, e.g. "Gerund ×1.5 mult". */
export function stepLabel(step: ScoreStep): string {
  const name = SOURCE_LABEL[step.source] ?? getRelic(step.source).name;
  switch (step.kind) {
    case "base":
      return `${step.value} base`;
    case "baseTimes":
      return `${name} ×${step.value} base`;
    case "bonus":
      return `${name} ${step.value < 0 ? "−" : "+"}${Math.abs(step.value)}`;
    case "multCap":
      return `${name} cap ×${step.value} mult`;
    case "mult":
      return `${name} +${step.value} mult`;
    case "multTimes":
      return `${name} ×${step.value} mult`;
  }
}

interface RelicBarProps {
  relics: string[];
  slots: number;
  /** Relics that affected the most recent word. */
  triggered: ReadonlySet<string>;
  /** Changes whenever a new word is scored, to replay the trigger animation. */
  triggerKey: number;
  onSell?: (index: number) => void;
  /** Negative when getting rid of the relic costs coins. */
  sellPrice?: (id: string) => number;
  /** Coins on hand, to grey out a removal the player can't pay for. */
  currency?: number;
}

export function RelicBar({ relics, slots, triggered, triggerKey, onSell, sellPrice, currency = Infinity }: RelicBarProps) {
  return (
    // In play, all slots fit one row even on a 375px phone; in the shop, Sell buttons need room to wrap.
    <section aria-label="Relics" className={onSell ? "flex flex-wrap gap-2" : "grid grid-cols-5 gap-1.5"}>
      {Array.from({ length: slots }, (_, i) => {
        const id = relics[i];
        if (!id) {
          return (
            <div
              key={`empty-${i}`}
              className={`h-9 rounded-lg ${onSell ? "min-w-16 flex-1" : "min-w-0"} border border-dashed border-tile-border`}
              aria-label="Empty relic slot"
            />
          );
        }
        const relic = getRelic(id);
        const fired = triggered.has(id);
        return (
          <div
            key={fired ? `${id}-${triggerKey}` : id}
            title={relic.description}
            className={`group relative flex items-center justify-center rounded-lg border-2 bg-surface px-1.5 py-1.5 text-center text-[11px] leading-tight font-semibold ${onSell ? "min-w-16 flex-1" : "min-w-0"} ${
              RARITY_STYLE[relic.rarity]
            } ${fired ? "animate-relic-pop ring-2 ring-accent" : ""}`}
          >
            {relic.name}
            {onSell && sellPrice && (
              <button
                onClick={() => onSell(i)}
                disabled={currency + sellPrice(id) < 0}
                className="ml-2 rounded bg-surface-2 px-1.5 py-0.5 text-[10px] font-medium text-muted hover:text-text disabled:opacity-40"
                aria-label={
                  sellPrice(id) < 0 ? `Pay ${-sellPrice(id)} coins to get rid of ${relic.name}` : `Sell ${relic.name} for ${sellPrice(id)} coins`
                }
              >
                {sellPrice(id) < 0 ? `Pay ◎${-sellPrice(id)}` : `Sell ◎${sellPrice(id)}`}
              </button>
            )}
            <div className="pointer-events-none absolute left-1/2 top-full z-10 mt-1 hidden w-48 -translate-x-1/2 rounded-md bg-text p-2 text-[11px] font-normal text-bg shadow-lg group-hover:block">
              {relic.description}
            </div>
          </div>
        );
      })}
    </section>
  );
}

interface ConsumableBarProps {
  items: readonly string[];
  slots: number;
  onUse?: (index: number) => void;
}

export function ConsumableBar({ items, slots, onUse }: ConsumableBarProps) {
  return (
    <section aria-label="Consumables" className="flex gap-2">
      {Array.from({ length: slots }, (_, i) => {
        const id = items[i];
        if (!id) {
          return (
            <div
              key={`empty-${i}`}
              className="h-9 flex-1 rounded-lg border border-dashed border-tile-border"
              aria-label="Empty consumable slot"
            />
          );
        }
        const item = consumable(id);
        return (
          <button
            key={`${id}-${i}`}
            onClick={() => onUse?.(i)}
            disabled={!onUse}
            title={item.description}
            className="h-9 flex-1 rounded-lg border border-accent/50 bg-accent-soft px-2 text-xs font-semibold disabled:opacity-60"
          >
            {onUse ? "Use: " : ""}
            {item.name}
          </button>
        );
      })}
    </section>
  );
}
