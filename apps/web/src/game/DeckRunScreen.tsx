"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { PlayedTile, SparkBurst } from "./PlayEffects";
import {
  deckLevelKind,
  handWordPaths,
  getStarterDeck,
  LEVEL_KINDS,
  bestHandWord,
  scoreHandWord,
  spellTiles,
  summarizeDeckRun,
  tilePoints,
  type DeckRunState,
  type HandLevelAction,
  type HandLevelState,
  type HandRejectReason,
  type Tile,
} from "@wr/engine";
import { DailyResult } from "./Daily";
import { DeckShopView } from "./DeckShopView";
import { ConsumableBar, RelicBar } from "./Inventory";
import { ActionButton, CountUp, FACE_DOWN_STYLE, FoundList, MOD_LABEL, MOD_STYLE, TileText, formatBreakdown } from "./shared";
import { BossBanner, ClearedPanel, RunHeader, RunSummaryPanel } from "./RunChrome";
import { useGame } from "./store";
import { Icon } from "./Icon";

const REJECTION_TEXT: Record<HandRejectReason, string> = {
  empty: "Pick some tiles first.",
  "not-a-word": "Not in the word list.",
  "boss-rule": "Boss rule: 1-tile words aren't allowed.",
  "no-discards": "No discards left this level.",
  "too-many": "Too many tiles selected.",
  "level-over": "The level is over.",
  "no-peeks": "No flips left before your next play.",
};

export function DeckRunScreen({ run, duel }: { run: DeckRunState; duel?: {
  actDeck(action: import("@wr/engine").DeckRunAction): void;
  goHome(): void;
  watching: boolean;
} }) {
  const game = useGame();
  const { startRun, playingDaily, daily } = game;
  const { goHome, actDeck } = duel ?? game;
  const dailyRecord = playingDaily ? daily : null;
  const dispatch = useCallback((action: HandLevelAction) => actDeck({ type: "level", action }), [actDeck]);
  const onTimeout = useCallback(() => dispatch({ type: "timeout" }), [dispatch]);
  const lastPlay = run.level.played.at(-1);
  const { level } = run;
  // One engine estimate drives the score, valid-word styling and relic preview.
  const estimate = useMemo(() => {
    const { selected, hidden, config, boss } = level;
    if (run.phase !== "level" || !selected.length || selected.length >= config.tileMult.length) return null;
    if (selected.some(id => hidden.includes(id)) || (boss === "no-singles" && selected.length === 1)) return null;
    return bestHandWord(level, selected, game.ctx!.dict);
  }, [level, run.phase, game.ctx]);
  const result = run.history.at(-1);
  const kind = deckLevelKind(run);
  const [resumedClear] = useState(run.phase === "cleared" ? run.history.length : null);
  const previousPhase = useRef(run.phase);
  useLayoutEffect(() => {
    // A purchase near the bottom of the shop can leave the next boss offscreen.
    if (!duel?.watching && previousPhase.current !== run.phase && (run.phase === "level" || run.phase === "cleared")) {
      window.scrollTo({ top: 0, behavior: "instant" });
    }
    previousPhase.current = run.phase;
  }, [run.phase, duel?.watching]);

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-4 px-4 pt-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      <RunHeader
        daily={dailyRecord?.date}
        round={run.round}
        rounds={run.config.rounds}
        kindIndex={run.kindIndex}
        inShop={run.phase === "shop"}
        currency={run.currency}
        onHome={goHome}
      />
      {run.phase === "shop" ? (
        <DeckShopView run={run} act={actDeck} />
      ) : (
        <>
          <RelicBar
            relics={run.relics}
            slots={run.config.shop.relicSlots}
            preview={estimate?.score.steps}
            scored={lastPlay?.score.steps}
            triggerKey={run.level.played.length}
          />
          {run.level.boss && run.phase === "level" && (
            <BossBanner boss={run.level.boss} timeLimitSeconds={run.level.timeLimitSeconds} onTimeout={onTimeout} />
          )}
          {run.phase === "cleared" && result?.reward && (
            <ClearedPanel
              celebrate={resumedClear !== run.history.length}
              kind={kind}
              score={result.score}
              targetScore={result.targetScore}
              reward={result.reward}
              leftoverLabel="Plays left"
              isFinal={run.round === run.config.rounds - 1 && run.kindIndex === LEVEL_KINDS.length - 1}
              onContinue={() => actDeck({ type: "continue" })}
            />
          )}
          {(run.phase === "won" || run.phase === "lost") && (
            <RunSummaryPanel
              won={run.phase === "won"}
              lostReason={`${lostReason(run.level)}: ${run.level.score} / ${run.level.targetScore}`}
              summary={summarizeDeckRun(run)}
              rounds={run.config.rounds}
              onHome={goHome}
              onNewRun={dailyRecord || duel ? undefined : () => startRun(run.starterDeck)}
            >
              {dailyRecord ? (
                <DailyResult record={dailyRecord} />
              ) : (
                <p className="mt-3 text-center text-sm text-muted">Deck: {getStarterDeck(run.starterDeck).name}</p>
              )}
            </RunSummaryPanel>
          )}
          <HandView level={level} estimate={estimate} interactive={!duel?.watching && run.phase === "level"} dispatch={dispatch} />
          <ConsumableBar
            items={run.consumables}
            slots={run.config.shop.consumableSlots}
            onUse={run.phase === "level" ? (index) => actDeck({ type: "use-consumable", index }) : undefined}
          />
          <FoundList found={run.level.played} />
          <DrawPile level={run.level} />
          {/* The debug panel lists every word in the hand, which would hand out answers in the daily. */}
          {!dailyRecord && !duel && <DeckDebugPanel run={run} />}
        </>
      )}
    </main>
  );
}

function lostReason(level: HandLevelState) {
  if (level.stuck) return "No word left to play, and no discards";
  if (level.timeLimitSeconds !== null && level.playsLeft > 0 && level.hand.length > 0) return "Time ran out";
  if (level.hand.length === 0) return "Ran out of tiles";
  return "Out of plays";
}

interface HandViewProps {
  level: HandLevelState;
  estimate: ReturnType<typeof bestHandWord>;
  interactive: boolean;
  dispatch(action: HandLevelAction): void;
}

function HandView({ level, estimate, interactive, dispatch }: HandViewProps) {

  useEffect(() => {
    if (!interactive) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (target?.closest("input, textarea")) return;
      // Enter on a focused button presses that button; elsewhere it plays.
      if (e.key === "Enter" && !target?.closest("button, a")) dispatch({ type: "play" });
      else if (e.key === "Backspace") dispatch({ type: "deselect-last" });
      else if (e.key === "Escape") dispatch({ type: "clear" });
      else if (e.key.toLowerCase() === "d" && !e.ctrlKey && !e.metaKey) dispatch({ type: "discard" });
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dispatch, interactive]);

  const { selected, hand, hidden, tiles, score, targetScore, lastRejection, config } = level;
  const progress = Math.min(1, score / targetScore);
  const [info, setInfo] = useState<string | null>(null);
  function resource(name: "play" | "trash" | "stack", label: string, description: string) {
    return (
      <button className="flex items-center justify-end gap-1.5 uppercase aria-pressed:text-accent"
        aria-pressed={info === description} onClick={() => setInfo(info === description ? null : description)}>
        <Icon name={name} size={15} /> {label}
      </button>
    );
  }
  const anyHidden = selected.some((id) => hidden.includes(id));
  const preview = anyHidden
    ? selected.map((id) => (hidden.includes(id) ? "??" : spellTiles(tiles, [id]))).join("")
    : spellTiles(tiles, selected);

  const [shakeKey, setShakeKey] = useState(0);
  useEffect(() => {
    if (lastRejection) setShakeKey((k) => k + 1);
  }, [level, lastRejection]);

  const canDiscard = interactive && selected.length > 0 && selected.length <= config.discardSize && level.discardsLeft > 0;
  const canPlay = interactive && selected.length > 0 && selected.length <= config.tileMult.length - 1;
  const last = level.played.at(-1);
  const reduced = useReducedMotion();
  const count = level.played.length;
  const previous = useRef(count);
  const scoreNumber = useRef<HTMLSpanElement>(null);
  const breaking = last?.tileIds.some((id) => level.destroyed.includes(id));
  const delay = breaking ? 0.29 : 0;
  const [effect, setEffect] = useState<number | null>(null);
  const [showSpent, setShowSpent] = useState(false);
  useLayoutEffect(() => {
    if (selected.length) setShowSpent(false);
  }, [selected.length]);
  // A resumed run or a fresh network snapshot of the same play must not replay effects.
  useLayoutEffect(() => {
    const played = count > previous.current;
    previous.current = count;
    if (!played || reduced) {
      setEffect(null);
      return;
    }
    setEffect(count);
    setShowSpent(true);
    const pulse = scoreNumber.current?.animate(
      { transform: ["scale(1)", "scale(1.08)", "scale(1)"] },
      { duration: 300, delay: delay * 1000, easing: "ease-out" },
    );
    const timer = window.setTimeout(() => setEffect(null), 1050);
    return () => {
      pulse?.cancel();
      window.clearTimeout(timer);
    };
  }, [count, reduced, delay]);
  const feedback = effect === count ? last : undefined;

  return (
    <>
      <div className="sr-only" aria-live="polite" aria-atomic>
        {lastRejection
          ? REJECTION_TEXT[lastRejection]
          : last
            ? `${last.word}: ${last.score.total} points. Score ${score} of ${targetScore}. ${level.playsLeft} plays and ${level.discardsLeft} discards left.`
            : ""}
      </div>

      <section className="level-entry relative rounded-xl bg-surface p-4 shadow-sm" aria-label="Level status">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-xs uppercase tracking-wide text-muted">Score</div>
            <div className="text-3xl font-bold tabular-nums">
              <span ref={scoreNumber} className="inline-block origin-left">
                {reduced ? score : <CountUp value={score} />}
              </span>{" "}
              <span className="text-lg font-medium text-muted">/ {reduced ? targetScore :
                <CountUp value={targetScore} from={level.played.length ? targetScore : 0} />}</span>
            </div>
          </div>
          <div className="grid grid-cols-[auto_auto] items-center gap-x-2 gap-y-1 text-right text-xs uppercase tracking-wide text-muted">
            {resource("play", "Plays", "Each valid word uses one play. Reach the target before your plays run out.")}
            <Pips count={level.playsLeft} total={Math.max(config.plays, level.playsLeft)} className="bg-accent" label="plays left" />
            {resource("trash", "Discards", level.boss === "single-use" ? "This boss prevents discards." :
              `Replace up to ${config.discardSize} selected tiles without using a play.`)}
            <Pips count={level.discardsLeft} total={Math.max(config.discards, level.discardsLeft)} className="bg-sky-500" label="discards left" />
            {resource("stack", "Deck", "The draw pile supplies replacement tiles. Open Draw pile below to see what remains.")}
            <span className="text-sm font-semibold normal-case text-text tabular-nums">{level.drawPile.length} left</span>
          </div>
        </div>
        {info && <p className="mt-2 text-xs text-muted" role="status">{info}</p>}
        <div className="relative mt-3 h-2 rounded-full bg-surface-2">
          <motion.div
            className={`h-full rounded-full ${progress >= 1 ? "bg-good shadow-[0_0_10px_var(--good)]" : "bg-accent"}`}
            initial={false}
            animate={{ width: `${progress * 100}%` }}
            transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 160, damping: 23 }}
          />
          {feedback && progress >= 1 && <SparkBurst key={count} delay={delay + 0.28} />}
        </div>
        {feedback && (
          <motion.div
            key={count}
            aria-hidden
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: [0, 1, 1, 0], y: [8, 0, -4, -18] }}
            transition={{ delay, duration: 0.72, times: [0, 0.14, 0.6, 1] }}
            className={`pointer-events-none absolute left-20 top-2 text-base font-bold ${feedback.score.total < 0 ? "text-bad" : "text-good"}`}
          >
            {feedback.score.total >= 0 ? "+" : ""}
            {feedback.score.total}
          </motion.div>
        )}
      </section>

      <motion.section
        key={shakeKey}
        className="flex min-h-28 flex-col items-center justify-center gap-2"
        animate={shakeKey > 0 ? { x: [0, -10, 10, -6, 6, 0] } : undefined}
        transition={{ duration: 0.35 }}
        aria-label="Word"
      >
        <div className="flex w-full justify-center gap-2">
          {Array.from({ length: Math.max(config.tileMult.length - 1, selected.length) }, (_, slot) => {
            const id = selected[slot];
            const spent = feedback?.tileIds[slot];
            if (showSpent && selected.length === 0 && spent !== undefined) {
              return <PlayedTile key={`${count}-${spent}`} tile={tiles[spent]!} broken={level.destroyed.includes(spent)} delay={delay} />;
            }
            return id === undefined ? (
              <div key={`empty-${slot}`} className="h-16 w-1/5 max-w-20 rounded-lg border-2 border-dashed border-tile-border/60" aria-hidden />
            ) : (
              <HandTile key={id} id={id} level={level} interactive={interactive} position={slot} dispatch={dispatch} valid={!!estimate} className="w-1/5 max-w-20" />
            );
          })}
        </div>
        <div className="text-sm text-muted">
          {lastRejection ? (
            <span className="text-bad">{REJECTION_TEXT[lastRejection]}</span>
          ) : !selected.length && showSpent && feedback ? (
            <span className="font-semibold">{feedback.word.toUpperCase()} · {formatBreakdown(feedback.score)}</span>
          ) : selected.length === 0 ? (
            "Pick tiles to play a word, or to discard"
          ) : (
            <>
              <span className="text-lg font-bold text-text">{(estimate?.word ?? preview).toUpperCase()}</span>
              {estimate ? (
                <span key={selected.join("-")} className="score-preview ml-2 inline-block text-good">
                  {formatBreakdown(estimate.score)} = <b>{estimate.score.total}</b>
                  {estimate.score.total >= 30 && <span aria-hidden className="ml-1 text-amber-600 dark:text-amber-400">✦</span>}
                </span>
              ) : (
                <span className="ml-2">{anyHidden ? "· face-down tiles hide the word" :
                  level.boss === "no-singles" && selected.length === 1 ? "· choose at least two tiles" : "· not a word yet"}</span>
              )}
            </>
          )}
        </div>
        {level.boss === "face-down" && interactive && (
          <div className="text-xs text-muted">
            Flips left before your next play: <b className="text-text">{level.peeksLeft ?? 0}</b>
          </div>
        )}
      </motion.section>

      <section className={`grid gap-2 ${hand.length > 8 ? "grid-cols-5" : "grid-cols-4"}`} aria-label="Hand">
        {hand.map((id, index) =>
          // A selected tile has moved up to the word; its place stays open until it is put back or played.
          selected.includes(id) ? (
            <div key={id} className="h-16 rounded-lg border-2 border-dashed border-tile-border/60" aria-hidden />
          ) : (
            <HandTile key={id} id={id} level={level} interactive={interactive} position={-1} dispatch={dispatch} drawIndex={index} />
          ),
        )}
      </section>

      <section className="grid grid-cols-3 gap-2">
        <ActionButton onClick={() => dispatch({ type: "clear" })} disabled={!interactive || selected.length === 0}>
          Clear
        </ActionButton>
        <ActionButton onClick={() => dispatch({ type: "discard" })} disabled={!canDiscard}>
          Discard
        </ActionButton>
        <ActionButton onClick={() => dispatch({ type: "play" })} disabled={!canPlay} primary ready={!!estimate}>
          Play
        </ActionButton>
      </section>
      <p className="-mt-2 text-center text-xs text-muted">
        Enter plays · D discards (up to {config.discardSize}) · Backspace undoes · Esc clears
      </p>
    </>
  );
}

/** One tile, either in the hand (`position` -1) or placed in the word at `position`. */
function HandTile({
  id,
  level,
  interactive,
  position,
  dispatch,
  drawIndex = 0,
  valid = false,
  className = "",
}: {
  id: number;
  level: HandLevelState;
  interactive: boolean;
  position: number;
  drawIndex?: number;
  valid?: boolean;
  dispatch(action: HandLevelAction): void;
  className?: string;
}) {
  const tile = level.tiles[id]!;
  const inWord = position >= 0;
  const reduced = useReducedMotion();
  const faceDown = level.hidden.includes(id);
  const [startedHidden] = useState(faceDown);
  const label = [
    faceDown ? "Face-down tile" : tile.mod === "wildcard" ? `Wild tile, ${tile.text.length} letters, 0 points` : `Tile ${tile.text}, ${tilePoints(tile)} points`,
    !faceDown && tile.mod && MOD_LABEL[tile.mod],
    inWord && `position ${position + 1} in the word, press to put back`,
  ]
    .filter(Boolean)
    .join(", ");
  const button = (
    <motion.button
      layout
      layoutId={`tile-${id}`}
      initial={reduced ? false : { opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0, transition: { delay: drawIndex * (level.spent.length ? 0.018 : 0.045), duration: 0.2, ease: "easeOut" } }}
      transition={{ type: "spring", stiffness: 480, damping: 32 }}
      whileHover={interactive && !reduced ? { y: -3 } : undefined}
      whileTap={interactive && !reduced ? { scale: 0.96, y: 0 } : undefined}
      onClick={() => dispatch(inWord ? { type: "deselect", tileId: id } : { type: "select", tileId: id })}
      disabled={!interactive}
      aria-label={label}
      className={`relative h-16 w-full rounded-lg border-2 text-lg font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${className} ${
        faceDown ? FACE_DOWN_STYLE : tile.mod ? MOD_STYLE[tile.mod] : "border-tile-border bg-tile"
      } ${inWord ? (valid ? "shadow-md ring-2 ring-good" : "shadow-md ring-2 ring-accent") : "shadow-[0_2px_0_var(--tile-border)] enabled:hover:border-accent"}`}
    >
      {inWord && !faceDown && tile.mod === "cursed" && <span aria-hidden className="curse-pulse pointer-events-none absolute inset-0 rounded-md" />}
      <TileText tile={tile} faceDown={faceDown} />
      {!reduced && !faceDown && !inWord && tile.mod === "gold" && (
        <span aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden rounded-md">
          <motion.span
            className="absolute inset-0 bg-linear-110 from-transparent via-white/50 to-transparent"
            initial={{ x: "-110%" }}
            animate={{ x: "110%" }}
            transition={{ delay: 0.22, duration: 0.6, ease: "easeInOut" }}
          />
        </span>
      )}
      {!faceDown && <span className="absolute bottom-0.5 right-1 text-[10px] font-medium text-muted tabular-nums">{tilePoints(tile)}</span>}
    </motion.button>
  );
  // Face-down tiles in the hand get a flip button beside the tile itself (buttons can't nest).
  if (inWord || !startedHidden) return button;
  const peeks = level.peeksLeft ?? 0;
  return (
    <div className="relative">
      <div className={!faceDown ? "flip-front" : undefined}>{button}</div>
      {!faceDown ? (
        <span aria-hidden className={`flip-back pointer-events-none absolute inset-0 grid place-items-center rounded-lg border-2 text-lg font-semibold ${FACE_DOWN_STYLE}`}>?</span>
      ) : (
        <button
          onClick={() => dispatch({ type: "peek", tileId: id })}
          disabled={!interactive || peeks <= 0}
          aria-label={`Flip face-down tile (${peeks} flips left)`}
          className="absolute left-1 top-1 rounded bg-accent px-1 text-[10px] font-bold uppercase text-white disabled:bg-surface-2 disabled:text-muted"
        >
          Flip
        </button>
      )}
    </div>
  );
}

function Pips({ count, total, className, label }: { count: number; total: number; className: string; label: string }) {
  return (
    <span className="flex justify-end gap-1" aria-label={`${count} ${label}`}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={`h-3 w-3 rounded-full ${i < count ? className : "bg-surface-2"}`} />
      ))}
    </span>
  );
}

/** What's left to draw, without revealing the order: lets players plan discards. */
function DrawPile({ level }: { level: HandLevelState }) {
  // Tiles group by letters and upgrade, so a gold "ing" shows apart from a plain one.
  // Face-down tiles group together as "?", without giving away their letters or upgrade.
  const groups = new Map<string, { tile: Tile | null; n: number }>();
  for (const id of level.drawPile) {
    const faceDown = level.hidden.includes(id);
    const tile = level.tiles[id]!;
    const key = faceDown ? "?" : `${tile.mod === "wildcard" ? "?".repeat(tile.text.length) : tile.text}|${tile.mod ?? ""}`;
    const group = groups.get(key);
    if (group) group.n++;
    else groups.set(key, { tile: faceDown ? null : tile, n: 1 });
  }
  const entries = [...groups].sort((a, b) => a[0].localeCompare(b[0]));
  return (
    <details className="rounded-xl bg-surface p-4 text-sm">
      <summary className="cursor-pointer text-muted">Draw pile · {level.drawPile.length} tiles left</summary>
      <p className="mt-2 flex flex-wrap gap-1.5">
        {entries.map(([key, { tile, n }]) => (
          <span
            key={key}
            aria-label={`${tile ? `${tile.mod === "wildcard" ? `${tile.text.length}-letter wild tile` : tile.text}${tile.mod && tile.mod !== "wildcard" ? `, ${MOD_LABEL[tile.mod]}` : ""}` : "face-down tile"}${n > 1 ? `, ${n} of them` : ""}`}
            className={`rounded border px-1.5 py-0.5 font-medium ${
              !tile ? FACE_DOWN_STYLE : tile.mod ? MOD_STYLE[tile.mod] : "border-transparent bg-surface-2"
            }`}
          >
            {tile ? <TileText tile={tile} /> : "?"}
            {n > 1 && <span className="text-muted"> ×{n}</span>}
          </span>
        ))}
      </p>
    </details>
  );
}

function DeckDebugPanel({ run }: { run: DeckRunState }) {
  const dict = useGame((s) => s.ctx!.dict);
  const { level } = run;
  const options = useMemo(() => {
    // Wild tiles can spell thousands of words per order; a few per order keeps the list readable.
    const best = new Map<string, number>();
    for (const { tileIds, words } of handWordPaths(level.tiles, level.hand, dict, 4, 3)) {
      for (const word of words) best.set(word, Math.max(best.get(word) ?? 0, scoreHandWord(level, tileIds, word).score.total));
    }
    return [...best].map(([word, score]) => ({ word, best: score })).sort((a, b) => b.best - a.best);
  }, [level, dict]);
  return (
    <details className="rounded-xl bg-surface p-4 text-sm">
      <summary className="cursor-pointer text-muted">
        Debug · seed {run.seed} · {options.length} words in this hand
      </summary>
      <p className="mt-2 leading-relaxed">
        {options.map((o) => (
          <span key={o.word} className="mr-2">
            {o.word} <span className="text-muted">{o.best}</span>
          </span>
        ))}
      </p>
    </details>
  );
}

