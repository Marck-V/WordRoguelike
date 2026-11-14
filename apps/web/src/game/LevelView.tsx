"use client";

import { useEffect, useRef, useState } from "react";
import { animate, AnimatePresence, motion } from "motion/react";
import {
  spellPattern,
  type FoundWord,
  type LevelAction,
  type LevelState,
  type RejectReason,
  type ScoreBreakdown,
  type Tile,
  type TileMod,
} from "@wr/engine";
import { stepLabel } from "./Inventory";

export const MOD_STYLE: Record<TileMod, string> = {
  gold: "border-amber-500 bg-amber-400/25",
  glass: "border-cyan-400 bg-cyan-300/15 border-dashed",
  wildcard: "border-violet-500 bg-violet-400/20",
  cursed: "border-bad bg-bad/15 text-bad",
};

export const MOD_LABEL: Record<TileMod, string> = { gold: "gold", glass: "glass", wildcard: "wildcard", cursed: "cursed" };

export const FACE_DOWN_STYLE = "border-tile-border bg-surface-2 text-muted";

/** `wholeWild` is deck mode, where every letter of a wild tile is wild. */
export function TileText({ tile, faceDown, wholeWild }: { tile: Tile; faceDown?: boolean; wholeWild?: boolean }) {
  if (faceDown) return <>?</>;
  if (tile.mod === "wildcard" && wholeWild) return <span className="text-violet-500">{"?".repeat(tile.text.length)}</span>;
  if (tile.mod !== "wildcard" || tile.wildIndex === undefined) return <>{tile.text}</>;
  return (
    <>
      {tile.text.slice(0, tile.wildIndex)}
      <span className="text-violet-500">?</span>
      {tile.text.slice(tile.wildIndex + 1)}
    </>
  );
}

const REJECTION_TEXT: Record<RejectReason, string> = {
  empty: "Pick some tiles first.",
  "not-a-word": "Not in the word list.",
  "already-found": "Already found that one.",
  "level-over": "The level is over.",
  "boss-rule": "Boss rule: 1-tile words aren't allowed.",
};

/** "(8 + 8) × 1.5", with a signed bonus so cursed tiles read correctly. */
export function formatBreakdown(score: ScoreBreakdown): string {
  const bonus = score.bonus === 0 ? "" : ` ${score.bonus > 0 ? "+" : "−"} ${Math.abs(score.bonus)}`;
  return `(${score.base}${bonus}) × ${score.multiplier}`;
}

interface Props {
  level: LevelState;
  order: number[];
  /** False once the level is over, or while a panel covers the board. */
  interactive: boolean;
  dispatch(action: LevelAction): void;
  shuffle(): void;
}

export function LevelView({ level, order, interactive, dispatch, shuffle }: Props) {
  useEffect(() => {
    if (!interactive) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (target?.closest("input, textarea")) return;
      // Enter on a focused button presses that button; elsewhere it submits.
      if (e.key === "Enter" && !target?.closest("button, a")) dispatch({ type: "submit" });
      else if (e.key === "Backspace") dispatch({ type: "deselect-last" });
      else if (e.key === "Escape") dispatch({ type: "clear" });
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dispatch, interactive]);

  const { board, selected, score, targetScore, submissionsLeft, found, lastRejection, broken, revealed, hidden } = level;
  // Face-down tiles stay hidden in the preview too, until the word is submitted.
  const preview = selected.some((id) => hidden.includes(id))
    ? selected.map((id) => (hidden.includes(id) ? "??" : spellPattern(board, [id]))).join("")
    : spellPattern(board, selected);
  const progress = Math.min(1, score / targetScore);

  // Each rejected submit is a new state object; bump a key to replay the shake.
  const [shakeKey, setShakeKey] = useState(0);
  useEffect(() => {
    if (lastRejection) setShakeKey((k) => k + 1);
  }, [level, lastRejection]);

  const lastWord = found.at(-1);

  return (
    <>
      <Announcer level={level} />

      <section className="relative rounded-xl bg-surface p-4 shadow-sm" aria-label="Level status">
        <div className="flex items-baseline justify-between">
          <div>
            <div className="text-xs uppercase tracking-wide text-muted">Score</div>
            <div className="text-3xl font-bold tabular-nums">
              <CountUp value={score} /> <span className="text-lg font-medium text-muted">/ {targetScore}</span>
            </div>
          </div>
          <div className="text-right">
            <div className="text-xs uppercase tracking-wide text-muted">Submissions</div>
            <div className="flex gap-1 pt-2" aria-label={`${submissionsLeft} submissions left`}>
              {Array.from({ length: Math.max(level.config.submissions, submissionsLeft) }, (_, i) => (
                <motion.span
                  key={i}
                  animate={{ scale: i < submissionsLeft ? 1 : 0.7 }}
                  className={`h-3 w-3 rounded-full ${i < submissionsLeft ? "bg-accent" : "bg-surface-2"}`}
                />
              ))}
            </div>
          </div>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-2">
          <motion.div
            className={`h-full ${progress >= 1 ? "bg-good" : "bg-accent"}`}
            initial={false}
            animate={{ width: `${progress * 100}%` }}
            transition={{ type: "spring", stiffness: 120, damping: 20 }}
          />
        </div>
        <AnimatePresence>
          {lastWord && (
            <motion.div
              key={found.length}
              aria-hidden
              initial={{ opacity: 0, y: 8, scale: 0.9 }}
              animate={{ opacity: 1, y: -6, scale: 1 }}
              exit={{ opacity: 0, y: -20 }}
              transition={{ duration: 0.35 }}
              className={`pointer-events-none absolute left-24 top-2 rounded-md px-2 py-0.5 text-sm font-bold shadow ${
                lastWord.score.total < 0 ? "bg-bad text-white" : "bg-good text-white"
              }`}
            >
              {lastWord.score.total >= 0 ? "+" : ""}
              {lastWord.score.total}
              <span className="ml-1 font-normal opacity-90">{formatBreakdown(lastWord.score)}</span>
            </motion.div>
          )}
        </AnimatePresence>
      </section>

      <motion.section
        key={shakeKey}
        className="flex min-h-16 flex-col items-center justify-center gap-1"
        animate={shakeKey > 0 ? { x: [0, -10, 10, -6, 6, 0] } : undefined}
        transition={{ duration: 0.35 }}
      >
        <div className="flex min-h-10 flex-wrap justify-center gap-1">
          <AnimatePresence initial={false}>
            {selected.map((id) => (
              <motion.span
                key={id}
                layout
                initial={{ scale: 0.5, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.5, opacity: 0 }}
                transition={{ type: "spring", stiffness: 500, damping: 28 }}
                className="rounded-md bg-accent px-2.5 py-1.5 text-lg font-semibold text-white"
              >
                <TileText tile={board.tiles[id]!} faceDown={hidden.includes(id)} />
              </motion.span>
            ))}
          </AnimatePresence>
        </div>
        <div className="text-sm text-muted">
          {lastRejection ? (
            <span className="text-bad">{REJECTION_TEXT[lastRejection]}</span>
          ) : preview ? (
            <>
              <span className="font-semibold text-text">{preview.toUpperCase()}</span> · {selected.length} tile
              {selected.length > 1 ? "s" : ""}
            </>
          ) : (
            "Tap up to 4 tiles in order"
          )}
        </div>
      </motion.section>

      <section className="grid grid-cols-4 gap-2" aria-label="Tiles">
        {order.map((id) => {
          const tile = board.tiles[id]!;
          const position = selected.indexOf(id);
          const isSelected = position >= 0;
          const isBroken = broken.includes(id);
          const isRevealed = revealed.includes(id);
          const isFaceDown = hidden.includes(id);
          const disabled = !interactive || isBroken || (isSelected && position !== selected.length - 1);
          const label = [
            isFaceDown ? "Face-down tile" : `Tile ${tile.text}`,
            !isFaceDown && tile.mod && MOD_LABEL[tile.mod],
            isBroken && "broken",
            isRevealed && "starts a hidden word",
            isSelected && `selected ${position + 1}`,
          ]
            .filter(Boolean)
            .join(", ");
          return (
            <motion.button
              key={id}
              layout
              transition={{ type: "spring", stiffness: 400, damping: 30 }}
              whileTap={disabled ? undefined : { scale: 0.92 }}
              animate={{ y: isSelected ? -3 : 0 }}
              onClick={() => dispatch(isSelected ? { type: "deselect-last" } : { type: "select", tileId: id })}
              disabled={disabled}
              aria-pressed={isSelected}
              aria-label={label}
              className={`relative h-14 rounded-lg border-2 text-lg font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                isBroken
                  ? "border-tile-border bg-surface-2 text-muted line-through opacity-40"
                  : isSelected
                    ? "border-accent bg-accent-soft text-text shadow-md"
                    : `${isFaceDown ? FACE_DOWN_STYLE : tile.mod ? MOD_STYLE[tile.mod] : "border-tile-border bg-tile"} hover:border-accent disabled:hover:border-tile-border`
              } ${isRevealed && !isSelected ? "ring-2 ring-good ring-offset-2 ring-offset-bg" : ""}`}
            >
              <TileText tile={tile} faceDown={isFaceDown} />
              {isSelected && (
                <span className="absolute right-1 top-0.5 text-[10px] font-bold text-accent">{position + 1}</span>
              )}
            </motion.button>
          );
        })}
      </section>

      <section className="grid grid-cols-4 gap-2">
        <ActionButton onClick={() => dispatch({ type: "clear" })} disabled={!interactive}>
          Clear
        </ActionButton>
        <ActionButton onClick={() => dispatch({ type: "deselect-last" })} disabled={!interactive}>
          Undo
        </ActionButton>
        <ActionButton onClick={shuffle} disabled={!interactive}>
          Shuffle
        </ActionButton>
        <ActionButton onClick={() => dispatch({ type: "submit" })} disabled={!interactive || !selected.length} primary>
          Submit
        </ActionButton>
      </section>
    </>
  );
}

/** Animates from whatever is currently shown to `value`, always landing exactly on it. */
export function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(value);
  const shownRef = useRef(value);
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

/** Screen-reader-only summary of the latest result, since the visible score animates. */
function Announcer({ level }: { level: LevelState }) {
  const last = level.found.at(-1);
  let text = "";
  if (level.lastRejection) text = REJECTION_TEXT[level.lastRejection];
  else if (last) {
    text = `${last.word}${last.isTarget ? ", hidden word" : ""}: ${last.score.total} points. Score ${level.score} of ${level.targetScore}. ${level.submissionsLeft} submissions left.`;
  }
  return (
    <div className="sr-only" aria-live="polite" aria-atomic>
      {text}
    </div>
  );
}

export function FoundList({ found }: { found: FoundWord[] }) {
  if (found.length === 0) return null;
  return (
    <section className="rounded-xl bg-surface p-4" aria-label="Words found">
      <h2 className="mb-2 text-xs uppercase tracking-wide text-muted">Found</h2>
      <ul className="flex flex-col gap-1">
        <AnimatePresence initial={false}>
          {found.map((f) => {
            const extras = f.score.steps.filter((s) => s.source !== "tiles");
            return (
              <motion.li
                key={f.word}
                initial={{ opacity: 0, x: -12 }}
                animate={{ opacity: 1, x: 0 }}
                className="tabular-nums"
              >
                <div className="flex justify-between">
                  <span className={f.isTarget ? "font-bold text-accent" : ""}>
                    {f.word} {f.isTarget && "★"}
                  </span>
                  <span className="text-muted">
                    {formatBreakdown(f.score)} = <span className="font-semibold text-text">{f.score.total}</span>
                  </span>
                </div>
                {extras.length > 0 && (
                  <div className="text-right text-xs text-muted">{extras.map(stepLabel).join(" · ")}</div>
                )}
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
        props.primary ? "bg-accent text-white" : "bg-surface-2"
      }`}
    >
      {props.children}
    </motion.button>
  );
}
