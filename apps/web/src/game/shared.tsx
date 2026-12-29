"use client";

// Small pieces used across the run screens: tile styles and text, score
// formatting, the animated score, the played-words list and the standard button.
import { useEffect, useRef, useState } from "react";
import { animate, AnimatePresence, motion } from "motion/react";
import type { ScoreBreakdown, Tile, TileMod } from "@wr/engine";
import { stepLabel } from "./Inventory";

export const MOD_STYLE: Record<TileMod, string> = {
  gold: "border-amber-500 bg-amber-400/25",
  glass: "border-cyan-400 bg-cyan-300/15 border-dashed",
  wildcard: "wild-tile border-violet-500 bg-violet-400/20",
  cursed: "border-bad bg-bad/15 text-bad",
};

export const MOD_LABEL: Record<TileMod, string> = { gold: "gold", glass: "glass", wildcard: "wildcard", cursed: "cursed" };

export const FACE_DOWN_STYLE = "border-tile-border bg-surface-2 text-muted";

/** A tile's face: its letters, "?" when face down, or a "?" per letter for a wild tile. */
export function TileText({ tile, faceDown }: { tile: Tile; faceDown?: boolean }) {
  if (faceDown) return <>?</>;
  if (tile.mod === "wildcard") return <span className="text-violet-500">{"?".repeat(tile.text.length)}</span>;
  return <>{tile.text}</>;
}

/** "(8 + 8) × 1.5", with a signed bonus so cursed tiles read correctly. */
export function formatBreakdown(score: ScoreBreakdown): string {
  const bonus = score.bonus === 0 ? "" : ` ${score.bonus > 0 ? "+" : "−"} ${Math.abs(score.bonus)}`;
  return `(${score.base}${bonus}) × ${score.multiplier}`;
}

/** Animates from whatever is currently shown to `value`, always landing exactly on it. */
export function CountUp({ value, from = value }: { value: number; from?: number }) {
  const [shown, setShown] = useState(from);
  const shownRef = useRef(from);
  useEffect(() => {
    const update = (v: number) => {
      shownRef.current = Math.round(v);
      setShown(shownRef.current);
    };
    const controls = animate(shownRef.current, value, {
      duration: 0.6,
      ease: "easeOut",
      onUpdate: update,
      onComplete: () => update(value),
    });
    // Animation frames pause in background tabs; timers still fire, so the score never stays stale.
    const settle = setTimeout(() => update(value), 700);
    return () => {
      controls.stop();
      clearTimeout(settle);
    };
  }, [value]);
  return <>{shown}</>;
}

/** The words played this level, each with its score breakdown. */
export function FoundList({ found }: { found: readonly { word: string; score: ScoreBreakdown }[] }) {
  if (found.length === 0) return null;
  return (
    <section className="rounded-xl bg-surface p-4" aria-label="Words played">
      <h2 className="mb-2 text-xs uppercase tracking-wide text-muted">Found</h2>
      <ul className="flex flex-col gap-1">
        <AnimatePresence initial={false}>
          {found.map((f, i) => {
            const extras = f.score.steps.filter((s) => s.source !== "tiles");
            return (
              // The same word can be played twice, so the position is the key.
              <motion.li key={i} initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} className="tabular-nums">
                <div className="flex justify-between">
                  <span>{f.word}</span>
                  <span className="text-muted">
                    {formatBreakdown(f.score)} = <span className="font-semibold text-text">{f.score.total}</span>
                  </span>
                </div>
                {extras.length > 0 && <div className="text-right text-xs text-muted">{extras.map(stepLabel).join(" · ")}</div>}
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ul>
    </section>
  );
}

export function ActionButton(props: {
  onClick: () => void;
  disabled?: boolean;
  primary?: boolean;
  ready?: boolean;
  children: React.ReactNode;
}) {
  return (
    <motion.button
      // Never a form's submit button: Enter in a text field should submit, not hit this.
      type="button"
      whileTap={props.disabled ? undefined : { scale: 0.95 }}
      onClick={props.onClick}
      disabled={props.disabled}
      className={`h-11 rounded-lg px-4 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-40 ${
        props.ready ? "score-preview bg-good text-white dark:text-black" : props.primary ? "bg-accent text-white" : "bg-surface-2"
      }`}
    >
      {props.children}
    </motion.button>
  );
}
