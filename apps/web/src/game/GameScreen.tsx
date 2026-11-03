"use client";

import { useCallback, useEffect, useMemo } from "react";
import { MotionConfig } from "motion/react";
import { LEVEL_KINDS, levelKind, summarizeRun, type LevelAction, type LevelState, type RunState } from "@wr/engine";
import { isDeckRun } from "@/persistence/types";
import { DeckRunScreen } from "./DeckRunScreen";
import { Home } from "./Home";
import { ConsumableBar, RelicBar } from "./Inventory";
import { FoundList, LevelView } from "./LevelView";
import { BossBanner, Centered, ClearedPanel, RunHeader, RunSummaryPanel } from "./RunChrome";
import { ShopView } from "./ShopView";
import { useGame } from "./store";
import { useRunSounds } from "./useRunSounds";

export function GameScreen() {
  return (
    // Respects the OS "reduce motion" setting for every animation below.
    <MotionConfig reducedMotion="user">
      <Game />
    </MotionConfig>
  );
}

function Game() {
  const { status, error, run, load } = useGame();
  const soundOn = useGame((s) => s.save.settings.sound);
  useRunSounds(run, soundOn);

  useEffect(() => {
    void load();
  }, [load]);

  if (status === "error") return <Centered>Couldn&apos;t load the word list: {error}</Centered>;
  if (status !== "ready") return <Centered>Loading word list…</Centered>;
  if (!run) return <Home />;
  return isDeckRun(run) ? <DeckRunScreen run={run} /> : <BoardRunScreen run={run} />;
}

/** The original mode: one fixed board per level. */
function BoardRunScreen({ run }: { run: RunState }) {
  const { order, startRun, goHome, act, shuffle } = useGame();
  const dispatch = useCallback((action: LevelAction) => act({ type: "level", action }), [act]);
  const onTimeout = useCallback(() => act({ type: "level", action: { type: "timeout" } }), [act]);
  const lastWord = run.level.found.at(-1);
  const triggered = useMemo(() => new Set(lastWord?.score.steps.map((s) => s.source) ?? []), [lastWord]);
  const result = run.history.at(-1);

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-4 px-4 pt-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      <RunHeader
        round={run.round}
        rounds={run.config.rounds}
        kindIndex={run.kindIndex}
        inShop={run.phase === "shop"}
        currency={run.currency}
        onHome={goHome}
      />
      {run.phase === "shop" ? (
        <ShopView run={run} act={act} />
      ) : (
        <>
          <RelicBar
            relics={run.relics}
            slots={run.config.shop.relicSlots}
            triggered={triggered}
            triggerKey={run.level.found.length}
          />
          {run.level.boss && run.phase === "level" && (
            <BossBanner boss={run.level.boss} mode="board" timeLimitSeconds={run.level.timeLimitSeconds} onTimeout={onTimeout} />
          )}
          {/* End-of-level panels sit above the board so they're on screen on phones. */}
          {run.phase === "cleared" && result?.reward && (
            <ClearedPanel
              kind={levelKind(run)}
              score={result.score}
              targetScore={result.targetScore}
              reward={result.reward}
              leftoverLabel="Submissions left"
              isFinal={run.round === run.config.rounds - 1 && run.kindIndex === LEVEL_KINDS.length - 1}
              onContinue={() => act({ type: "continue" })}
            >
              <HiddenWords level={run.level} />
            </ClearedPanel>
          )}
          {(run.phase === "won" || run.phase === "lost") && (
            <RunSummaryPanel
              won={run.phase === "won"}
              lostReason={`${
                run.level.timeLimitSeconds !== null && run.level.submissionsLeft > 0 ? "Time ran out" : "Missed the target"
              }: ${run.level.score} / ${run.level.targetScore}`}
              summary={summarizeRun(run)}
              rounds={run.config.rounds}
              onHome={goHome}
              onNewRun={() => startRun()}
            >
              <HiddenWords level={run.level} />
            </RunSummaryPanel>
          )}
          <LevelView level={run.level} order={order} interactive={run.phase === "level"} dispatch={dispatch} shuffle={shuffle} />
          <ConsumableBar
            items={run.consumables}
            slots={run.config.shop.consumableSlots}
            onUse={run.phase === "level" ? (index) => act({ type: "use-consumable", index }) : undefined}
          />
          <FoundList found={run.level.found} />
          <BoardDebugPanel run={run} />
        </>
      )}
    </main>
  );
}

function HiddenWords({ level }: { level: LevelState }) {
  const { board } = level;
  return (
    <p className="mt-3 text-center text-sm text-muted">
      Hidden words: {board.targets.map((t) => t.tileIds.map((id) => board.tiles[id]!.text).join("·")).join(", ")}
    </p>
  );
}

function BoardDebugPanel({ run }: { run: RunState }) {
  const { board } = run.level;
  return (
    <details className="rounded-xl bg-surface p-4 text-sm">
      <summary className="cursor-pointer text-muted">
        Debug · seed {run.seed} · {board.words.length} words on this board
      </summary>
      <p className="mt-2 text-muted">Targets: {board.targets.map((t) => t.word).join(", ")}</p>
      <p className="mt-2 leading-relaxed">
        {board.words.map((w) => (
          <span key={w.word} className={`mr-2 ${w.isTarget ? "font-bold text-accent" : w.common ? "" : "text-muted"}`}>
            {w.word}
          </span>
        ))}
      </p>
    </details>
  );
}
