"use client";

import { useEffect } from "react";
import {
  spellPattern,
  type FoundWord,
  type LevelAction,
  type LevelState,
  type RejectReason,
  type Tile,
  type TileMod,
} from "@wr/engine";
import { stepLabel } from "./Inventory";

const MOD_STYLE: Record<TileMod, string> = {
  gold: "border-amber-500 bg-amber-400/25",
  glass: "border-cyan-400 bg-cyan-300/15 border-dashed",
  wildcard: "border-violet-500 bg-violet-400/20",
  cursed: "border-bad bg-bad/15 text-bad",
};

const MOD_LABEL: Record<TileMod, string> = { gold: "gold", glass: "glass", wildcard: "wildcard", cursed: "cursed" };

const FACE_DOWN_STYLE = "border-tile-border bg-surface-2 text-muted";

function TileText({ tile, faceDown }: { tile: Tile; faceDown?: boolean }) {
  if (faceDown) return <>?</>;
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
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea")) return;
      if (e.key === "Enter") dispatch({ type: "submit" });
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

  return (
    <>
      <section className="rounded-xl bg-surface p-4 shadow-sm" aria-label="Level status">
        <div className="flex items-baseline justify-between">
          <div>
            <div className="text-xs uppercase tracking-wide text-muted">Score</div>
            <div className="text-3xl font-bold tabular-nums" aria-live="polite">
              {score} <span className="text-lg font-medium text-muted">/ {targetScore}</span>
            </div>
          </div>
          <div className="text-right">
            <div className="text-xs uppercase tracking-wide text-muted">Submissions</div>
            <div className="flex gap-1 pt-2" aria-label={`${submissionsLeft} submissions left`}>
              {Array.from({ length: level.config.submissions }, (_, i) => (
                <span
                  key={i}
                  className={`h-3 w-3 rounded-full ${i < submissionsLeft ? "bg-accent" : "bg-surface-2"}`}
                />
              ))}
            </div>
          </div>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-2">
          <div className="h-full bg-accent transition-[width] duration-300" style={{ width: `${progress * 100}%` }} />
        </div>
      </section>

      <section className="flex min-h-16 flex-col items-center justify-center gap-1" aria-live="polite">
        <div className="flex min-h-10 flex-wrap justify-center gap-1">
          {selected.map((id) => (
            <span key={id} className="rounded-md bg-accent px-2.5 py-1.5 text-lg font-semibold text-white">
              <TileText tile={board.tiles[id]!} faceDown={hidden.includes(id)} />
            </span>
          ))}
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
      </section>

      <section className="grid grid-cols-4 gap-2" aria-label="Tiles">
        {order.map((id) => {
          const tile = board.tiles[id]!;
          const position = selected.indexOf(id);
          const isSelected = position >= 0;
          const isBroken = broken.includes(id);
          const isRevealed = revealed.includes(id);
          const isFaceDown = hidden.includes(id);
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
            <button
              key={id}
              onClick={() => dispatch(isSelected ? { type: "deselect-last" } : { type: "select", tileId: id })}
              disabled={!interactive || isBroken || (isSelected && position !== selected.length - 1)}
              aria-pressed={isSelected}
              aria-label={label}
              className={`relative h-14 rounded-lg border-2 text-lg font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                isBroken
                  ? "border-tile-border bg-surface-2 text-muted line-through opacity-40"
                  : isSelected
                    ? "border-accent bg-accent-soft text-text"
                    : `${isFaceDown ? FACE_DOWN_STYLE : tile.mod ? MOD_STYLE[tile.mod] : "border-tile-border bg-tile"} hover:border-accent disabled:hover:border-tile-border`
              } ${isRevealed && !isSelected ? "ring-2 ring-good ring-offset-2 ring-offset-bg" : ""}`}
            >
              <TileText tile={tile} faceDown={isFaceDown} />
              {isSelected && (
                <span className="absolute right-1 top-0.5 text-[10px] font-bold text-accent">{position + 1}</span>
              )}
            </button>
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

export function FoundList({ found }: { found: FoundWord[] }) {
  if (found.length === 0) return null;
  return (
    <section className="rounded-xl bg-surface p-4" aria-label="Words found">
      <h2 className="mb-2 text-xs uppercase tracking-wide text-muted">Found</h2>
      <ul className="flex flex-col gap-1">
        {found.map((f) => {
          const extras = f.score.steps.filter((s) => s.source !== "tiles");
          return (
            <li key={f.word} className="tabular-nums">
              <div className="flex justify-between">
                <span className={f.isTarget ? "font-bold text-accent" : ""}>
                  {f.word} {f.isTarget && "★"}
                </span>
                <span className="text-muted">
                  ({f.score.base}
                  {f.score.bonus > 0 && ` + ${f.score.bonus}`}) × {f.score.multiplier} ={" "}
                  <span className="font-semibold text-text">{f.score.total}</span>
                </span>
              </div>
              {extras.length > 0 && (
                <div className="text-right text-xs text-muted">{extras.map(stepLabel).join(" · ")}</div>
              )}
            </li>
          );
        })}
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
    <button
      onClick={props.onClick}
      disabled={props.disabled}
      className={`h-11 rounded-lg px-4 font-semibold disabled:opacity-40 ${
        props.primary ? "bg-accent text-white" : "bg-surface-2"
      }`}
    >
      {props.children}
    </button>
  );
}
