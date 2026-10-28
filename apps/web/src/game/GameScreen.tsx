"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  getBoss,
  LEVEL_KINDS,
  levelKind,
  summarizeRun,
  type LevelAction,
  type LevelKind,
  type LevelState,
  type RunState,
} from "@wr/engine";
import { motion, MotionConfig } from "motion/react";
import { Home } from "./Home";
import { ConsumableBar, RelicBar } from "./Inventory";
import { ActionButton, FoundList, LevelView } from "./LevelView";
import { ShopView } from "./ShopView";
import { useGame } from "./store";
import { useRunSounds } from "./useRunSounds";

const KIND_LABEL: Record<LevelKind, string> = { small: "Small", big: "Big", boss: "Boss" };

export function GameScreen() {
  return (
    // Respects the OS "reduce motion" setting for every animation below.
    <MotionConfig reducedMotion="user">
      <Game />
    </MotionConfig>
  );
}

function Game() {
  const { status, error, run, order, load, startRun, goHome, act, shuffle } = useGame();
  const soundOn = useGame((s) => s.save.settings.sound);
  const dispatch = useCallback((action: LevelAction) => act({ type: "level", action }), [act]);
  const lastWord = run?.level.found.at(-1);
  const triggered = useMemo(
    () => new Set(lastWord?.score.steps.map((s) => s.source) ?? []),
    [lastWord],
  );
  useRunSounds(run, soundOn);

  useEffect(() => {
    void load();
  }, [load]);

  if (status === "error") return <Centered>Couldn&apos;t load the word list: {error}</Centered>;
  if (status !== "ready") return <Centered>Loading word list…</Centered>;
  if (!run) return <Home />;

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-4 px-4 pt-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      <RunHeader run={run} onHome={goHome} />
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
          {run.level.boss && run.phase === "level" && <BossBanner run={run} />}
          {/* End-of-level panels sit above the board so they're on screen on phones. */}
          {run.phase === "cleared" && <ClearedPanel run={run} onContinue={() => act({ type: "continue" })} />}
          {(run.phase === "won" || run.phase === "lost") && (
            <RunSummaryPanel run={run} onNewRun={startRun} onHome={goHome} />
          )}
          <LevelView
            level={run.level}
            order={order}
            interactive={run.phase === "level"}
            dispatch={dispatch}
            shuffle={shuffle}
          />
          <ConsumableBar
            items={run.consumables}
            slots={run.config.shop.consumableSlots}
            onUse={run.phase === "level" ? (index) => act({ type: "use-consumable", index }) : undefined}
          />
          <FoundList found={run.level.found} />
          <DebugPanel run={run} />
        </>
      )}
    </main>
  );
}

function RunHeader({ run, onHome }: { run: RunState; onHome(): void }) {
  const kind = levelKind(run);
  return (
    <header className="flex items-center justify-between gap-3">
      <div>
        <div className="text-xs uppercase tracking-wide text-muted">
          Round {run.round + 1} / {run.config.rounds}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xl font-bold">
            {run.phase === "shop" ? `${KIND_LABEL[kind]} level cleared` : `${KIND_LABEL[kind]} level`}
          </span>
          <span className="flex gap-1" aria-hidden>
            {LEVEL_KINDS.map((k, i) => (
              <span
                key={k}
                className={`h-2 w-5 rounded-full ${
                  i < run.kindIndex ? "bg-good" : i === run.kindIndex ? "bg-accent" : "bg-surface-2"
                }`}
              />
            ))}
          </span>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <span className="rounded-lg bg-surface px-3 py-1.5 font-semibold tabular-nums" aria-label="Coins">
          ◎ {run.currency}
        </span>
        <MuteButton />
        <button
          onClick={onHome}
          className="text-sm text-muted underline-offset-2 hover:underline"
          title="Your run is saved; continue it from the home screen."
        >
          Home
        </button>
      </div>
    </header>
  );
}

function MuteButton() {
  const sound = useGame((s) => s.save.settings.sound);
  const updateSettings = useGame((s) => s.updateSettings);
  return (
    <button
      onClick={() => updateSettings({ sound: !sound })}
      aria-pressed={!sound}
      aria-label={sound ? "Mute sound" : "Unmute sound"}
      title={sound ? "Mute sound" : "Unmute sound"}
      className="grid h-9 w-9 place-items-center rounded-lg bg-surface text-base"
    >
      {sound ? "🔊" : "🔇"}
    </button>
  );
}

/** End-of-level panels pop in so the result is noticed. */
const panelMotion = {
  initial: { opacity: 0, scale: 0.94, y: -8 },
  animate: { opacity: 1, scale: 1, y: 0 },
  transition: { type: "spring" as const, stiffness: 260, damping: 22 },
};

function BossBanner({ run }: { run: RunState }) {
  const boss = getBoss(run.level.boss!);
  const timed = run.level.timeLimitSeconds !== null;
  const timersOn = useGame((s) => s.save.settings.bossTimeLimits);
  return (
    <section className="flex items-center justify-between gap-3 rounded-xl border-2 border-bad/50 bg-bad/10 px-4 py-3">
      <div>
        <div className="text-xs font-bold uppercase tracking-wide text-bad">Boss · {boss.name}</div>
        <div className="text-sm">
          {timed && !timersOn ? "Time limit is off in Settings. No countdown this level." : boss.description}
        </div>
      </div>
      {timed && timersOn && <BossTimer limit={run.level.timeLimitSeconds!} />}
    </section>
  );
}

function BossTimer({ limit }: { limit: number }) {
  const startedAt = useGame((s) => s.levelStartedAt);
  const act = useGame((s) => s.act);
  const [now, setNow] = useState(() => Date.now());
  const left = Math.max(0, Math.ceil(limit - (now - startedAt) / 1000));

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (left === 0) act({ type: "level", action: { type: "timeout" } });
  }, [left, act]);

  const mm = Math.floor(left / 60);
  const ss = String(left % 60).padStart(2, "0");
  return (
    <div
      className={`shrink-0 rounded-lg px-3 py-1.5 text-xl font-bold tabular-nums ${left <= 15 ? "bg-bad text-white" : "bg-surface"}`}
      role="timer"
      aria-label={`${left} seconds left`}
    >
      {mm}:{ss}
    </div>
  );
}

function ClearedPanel({ run, onContinue }: { run: RunState; onContinue(): void }) {
  const result = run.history.at(-1)!;
  const reward = result.reward!;
  const isFinal = run.round === run.config.rounds - 1 && run.kindIndex === LEVEL_KINDS.length - 1;
  return (
    <motion.section {...panelMotion} className="rounded-xl bg-good/15 p-4" role="status">
      <div className="text-center text-lg font-bold">{KIND_LABEL[result.kind]} level cleared!</div>
      <div className="mt-1 text-center text-sm text-muted">
        {result.score} / {result.targetScore} points
      </div>
      <dl className="mx-auto mt-3 grid max-w-xs grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm tabular-nums">
        <dt>Cleared</dt>
        <dd>◎ {reward.clear}</dd>
        <dt>Submissions left</dt>
        <dd>◎ {reward.submissionsLeft}</dd>
        <dt>Overkill</dt>
        <dd>◎ {reward.overkill}</dd>
        {reward.relics > 0 && (
          <>
            <dt>Relics</dt>
            <dd>◎ {reward.relics}</dd>
          </>
        )}
        <dt className="border-t border-tile-border pt-1 font-semibold">Earned</dt>
        <dd className="border-t border-tile-border pt-1 font-semibold">◎ {reward.total}</dd>
      </dl>
      <HiddenWords level={run.level} />
      <div className="mt-3 flex justify-center">
        <ActionButton onClick={onContinue} primary>
          {isFinal ? "Finish run" : "Go to shop"}
        </ActionButton>
      </div>
    </motion.section>
  );
}

function RunSummaryPanel({ run, onNewRun, onHome }: { run: RunState; onNewRun(): void; onHome(): void }) {
  const summary = summarizeRun(run);
  const won = run.phase === "won";
  return (
    <motion.section {...panelMotion} className={`rounded-xl p-4 ${won ? "bg-good/15" : "bg-bad/15"}`} role="status">
      <div className="text-center text-lg font-bold">{won ? "Run complete!" : "Run over"}</div>
      {!won && (
        <div className="mt-1 text-center text-sm text-muted">
          {run.level.timeLimitSeconds !== null && run.level.submissionsLeft > 0 ? "Time ran out" : "Missed the target"}:{" "}
          {run.level.score} / {run.level.targetScore}
        </div>
      )}
      <dl className="mx-auto mt-3 grid max-w-xs grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm tabular-nums">
        <dt>Total score</dt>
        <dd className="font-semibold">{summary.totalScore}</dd>
        <dt>Round reached</dt>
        <dd>
          {summary.roundReached} / {run.config.rounds}
        </dd>
        <dt>Levels cleared</dt>
        <dd>{summary.levelsCleared}</dd>
        <dt>Words found</dt>
        <dd>{summary.wordsFound}</dd>
        <dt>Coins earned</dt>
        <dd>◎ {summary.currencyEarned}</dd>
      </dl>
      <HiddenWords level={run.level} />
      <div className="mt-3 flex justify-center gap-2">
        <ActionButton onClick={onHome}>Home</ActionButton>
        <ActionButton onClick={onNewRun} primary>
          New run
        </ActionButton>
      </div>
    </motion.section>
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

function DebugPanel({ run }: { run: RunState }) {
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

function Centered({ children }: { children: React.ReactNode }) {
  return <main className="grid min-h-dvh place-items-center p-4 text-muted">{children}</main>;
}
