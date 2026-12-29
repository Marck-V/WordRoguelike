"use client";

// Pieces around a run: the header, boss banner and
// timer, and the end-of-level panels.
import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { getBoss, LEVEL_KINDS, type BossId, type LevelKind, type Reward, type RunSummary } from "@wr/engine";
import { ActionButton, CountUp } from "./shared";
import { useGame } from "./store";

export const KIND_LABEL: Record<LevelKind, string> = { small: "Small", big: "Big", boss: "Boss" };

/** End-of-level panels pop in so the result is noticed. */
const panelMotion = {
  initial: { opacity: 0, scale: 0.94, y: -8 },
  animate: { opacity: 1, scale: 1, y: 0 },
  transition: { type: "spring" as const, stiffness: 260, damping: 22 },
};

interface HeaderProps {
  round: number;
  rounds: number;
  kindIndex: number;
  inShop: boolean;
  currency: number;
  onHome(): void;
  /** Set on the daily run: its date. */
  daily?: string;
}

function Coins({ value }: { value: number }) {
  const reduced = useReducedMotion();
  const [balance, setBalance] = useState({ value, delta: 0 });
  if (balance.value !== value) setBalance({ value, delta: value - balance.value });
  return (
    <span className="relative rounded-lg bg-surface px-2 py-1.5 font-semibold whitespace-nowrap tabular-nums sm:px-3" aria-label={`Coins: ${value}`}>
      ◎ {reduced ? value : <CountUp value={value} />}
      {!!balance.delta && !reduced && (
        <span key={value} aria-hidden className={`bonus-float pointer-events-none absolute inset-x-0 top-1 text-center text-sm font-bold ${balance.delta > 0 ? "text-amber-700 dark:text-amber-400" : "text-bad"}`}>
          {balance.delta > 0 ? "+" : "−"}{Math.abs(balance.delta)}
        </span>
      )}
    </span>
  );
}

export function RunHeader({ round, rounds, kindIndex, inShop, currency, onHome, daily }: HeaderProps) {
  const kind = LEVEL_KINDS[kindIndex]!;
  return (
    <header className={`flex items-center justify-between gap-3 ${inShop ? "sticky top-0 z-30 -mt-4 bg-bg pt-4 pb-2" : ""}`}>
      <div>
        <div className="text-xs uppercase tracking-wide text-muted">
          {daily && <span className="mr-2 rounded bg-violet-600 px-1.5 py-0.5 font-semibold text-white">Daily {daily}</span>}
          Round {round + 1} / {rounds}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-lg font-bold sm:text-xl">
            {inShop ? `${KIND_LABEL[kind]} level cleared` : `${KIND_LABEL[kind]} level`}
          </span>
          <span className="flex gap-1" aria-hidden>
            {LEVEL_KINDS.map((k, i) => (
              <span
                key={k}
                className={`h-2 w-3 rounded-full sm:w-5 ${i < kindIndex ? "bg-good" : i === kindIndex ? "bg-accent" : "bg-surface-2"}`}
              />
            ))}
          </span>
        </div>
      </div>
      <div className="flex items-center gap-2 sm:gap-3">
        <Coins value={currency} />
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

interface BossBannerProps {
  boss: BossId;
  timeLimitSeconds: number | null;
  onTimeout(): void;
}

export function BossBanner({ boss, timeLimitSeconds, onTimeout }: BossBannerProps) {
  const { name, description } = getBoss(boss);
  const timersOn = useGame((s) => s.save.settings.bossTimeLimits);
  const timed = timeLimitSeconds !== null;
  return (
    <section className="flex items-center justify-between gap-3 rounded-xl border-2 border-bad/50 bg-bad/10 px-4 py-3">
      <div>
        <div className="text-xs font-bold uppercase tracking-wide text-bad">Boss · {name}</div>
        <div className="text-sm">
          {timed && !timersOn ? "Time limit is off in Settings. No countdown this level." : description}
        </div>
      </div>
      {timed && timersOn && <BossTimer limit={timeLimitSeconds} onTimeout={onTimeout} />}
    </section>
  );
}

function BossTimer({ limit, onTimeout }: { limit: number; onTimeout(): void }) {
  const startedAt = useGame((s) => s.levelStartedAt);
  const [now, setNow] = useState(() => Date.now());
  const left = Math.max(0, Math.ceil(limit - (now - startedAt) / 1000));

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (left === 0) onTimeout();
  }, [left, onTimeout]);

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

interface ClearedPanelProps {
  kind: LevelKind;
  score: number;
  targetScore: number;
  reward: Reward;
  /** Label for the reward line paid per unused play or submission. */
  leftoverLabel: string;
  isFinal: boolean;
  onContinue(): void;
  children?: React.ReactNode;
}

export function ClearedPanel({ kind, score, targetScore, reward, leftoverLabel, isFinal, onContinue, children }: ClearedPanelProps) {
  return (
    <motion.section {...panelMotion} className="rounded-xl bg-good/15 p-4" role="status">
      <div className="text-center text-lg font-bold">{KIND_LABEL[kind]} level cleared!</div>
      <div className="mt-1 text-center text-sm text-muted">
        {score} / {targetScore} points
      </div>
      <dl className="mx-auto mt-3 grid max-w-xs grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm tabular-nums">
        <dt>Cleared</dt>
        <dd>◎ {reward.clear}</dd>
        <dt>{leftoverLabel}</dt>
        <dd>◎ {reward.submissionsLeft}</dd>
        <dt>Overkill</dt>
        <dd>◎ {reward.overkill}</dd>
        {reward.relics !== 0 && (
          <>
            <dt>Relics</dt>
            <dd className={reward.relics < 0 ? "text-bad" : undefined}>
              {reward.relics < 0 ? `−◎ ${-reward.relics}` : `◎ ${reward.relics}`}
            </dd>
          </>
        )}
        <dt className="border-t border-tile-border pt-1 font-semibold">Earned</dt>
        <dd className="border-t border-tile-border pt-1 font-semibold">◎ {reward.total}</dd>
      </dl>
      {children}
      <div className="mt-3 flex justify-center">
        <ActionButton onClick={onContinue} primary>
          {isFinal ? "Finish run" : "Go to shop"}
        </ActionButton>
      </div>
    </motion.section>
  );
}

interface SummaryPanelProps {
  won: boolean;
  /** Shown under the title when the run was lost. */
  lostReason: string;
  summary: RunSummary;
  rounds: number;
  onHome(): void;
  /** Left out for the daily run, which has one try. */
  onNewRun?(): void;
  children?: React.ReactNode;
}

export function RunSummaryPanel({ won, lostReason, summary, rounds, onHome, onNewRun, children }: SummaryPanelProps) {
  return (
    <motion.section {...panelMotion} className={`rounded-xl p-4 ${won ? "bg-good/15" : "bg-bad/15"}`} role="status">
      <div className="text-center text-lg font-bold">{won ? "Run complete!" : "Run over"}</div>
      {!won && <div className="mt-1 text-center text-sm text-muted">{lostReason}</div>}
      <dl className="mx-auto mt-3 grid max-w-xs grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm tabular-nums">
        <dt>Total score</dt>
        <dd className="font-semibold">{summary.totalScore}</dd>
        <dt>Round reached</dt>
        <dd>
          {summary.roundReached} / {rounds}
        </dd>
        <dt>Levels cleared</dt>
        <dd>{summary.levelsCleared}</dd>
        <dt>Words played</dt>
        <dd>{summary.wordsFound}</dd>
        <dt>Coins earned</dt>
        <dd>◎ {summary.currencyEarned}</dd>
        {summary.bestWord && (
          <>
            <dt>Best word</dt>
            <dd>
              {summary.bestWord.word} ({summary.bestWord.score})
            </dd>
          </>
        )}
      </dl>
      {children}
      <div className="mt-3 flex justify-center gap-2">
        <ActionButton onClick={onHome}>Home</ActionButton>
        {onNewRun && (
          <ActionButton onClick={onNewRun} primary>
            New run
          </ActionButton>
        )}
      </div>
    </motion.section>
  );
}

export function Centered({ children }: { children: React.ReactNode }) {
  return <main className="grid min-h-dvh place-items-center p-4 text-muted">{children}</main>;
}
