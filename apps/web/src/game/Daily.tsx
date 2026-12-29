"use client";

// The daily run's screens: the home-screen card, the name prompt, the
// leaderboard, and what shows when a daily run ends.
import { useCallback, useEffect, useState } from "react";
import { dailyDate, DAILY_CONFIG, LEVEL_KINDS, getStarterDeck, type DeckRunState } from "@wr/engine";
import type { DailyRecord } from "@/persistence/types";
import * as api from "./api";
import { ActionButton } from "./shared";
import { useGame } from "./store";

const TOTAL_LEVELS = DAILY_CONFIG.rounds * LEVEL_KINDS.length;

const isOver = (run: DeckRunState) => run.phase === "won" || run.phase === "lost";

/** The day before `date` (YYYY-MM-DD), in UTC. */
const previousDay = (date: string) => dailyDate(new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000));

/** A line to paste anywhere: no spoilers, just how it went. */
export function shareText(date: string, levelsCleared: number, totalScore: number, rank: number | null) {
  const boxes = Array.from({ length: TOTAL_LEVELS }, (_, i) => (i < levelsCleared ? "🟩" : "⬛")).join("");
  return [
    `Word Roguelike daily ${date}`,
    `${boxes} ${levelsCleared}/${TOTAL_LEVELS} levels · ${totalScore.toLocaleString()} pts${rank ? ` · #${rank}` : ""}`,
  ].join("\n");
}

/** The home-screen entry point, showing today's state. */
export function DailyCard({ onLeaderboard }: { onLeaderboard(): void }) {
  const { player, daily, startDaily, dailyError } = useGame();
  const [askName, setAskName] = useState(false);
  const [busy, setBusy] = useState(false);
  const today = dailyDate();
  const mine: DailyRecord | null = daily?.date === today ? daily : null;

  const play = async () => {
    if (!player) return setAskName(true);
    setBusy(true);
    await startDaily();
    setBusy(false);
  };

  let label = "Play today's daily";
  let detail = "Same deck and seed for everyone. One try.";
  if (mine && !isOver(mine.run)) {
    label = "Continue daily";
    detail = `Round ${mine.run.round + 1} · ${LEVEL_KINDS[mine.run.kindIndex]} level`;
  } else if (mine) {
    label = "Today's daily: done";
    const s = mine.submitted;
    detail = s
      ? `${s.levelsCleared}/${TOTAL_LEVELS} levels · ${s.totalScore} pts${s.rank ? ` · #${s.rank} of ${s.rankedCount}` : ""}`
      : "Sending your result…";
  }

  return (
    <div className="flex flex-col gap-2 rounded-xl border-2 border-violet-500/60 bg-violet-400/10 p-3">
      {askName ? (
        <NamePrompt
          onDone={async () => {
            setAskName(false);
            setBusy(true);
            await startDaily();
            setBusy(false);
          }}
          onCancel={() => setAskName(false)}
        />
      ) : (
        <>
          <button
            onClick={mine && isOver(mine.run) ? onLeaderboard : play}
            disabled={busy}
            className="rounded-lg bg-violet-600 px-4 py-2.5 text-lg font-semibold text-white disabled:opacity-60"
          >
            {busy ? "Loading…" : label}
            <span className="block text-xs font-normal opacity-90">{detail}</span>
          </button>
          <button onClick={onLeaderboard} className="text-sm text-muted underline-offset-2 hover:underline">
            Daily leaderboard
          </button>
        </>
      )}
      {dailyError && <p className="text-sm text-bad">{dailyError}</p>}
    </div>
  );
}

/** Asks for a display name and creates this browser's leaderboard identity. */
export function NamePrompt({ onDone, onCancel, rename, duel }: { onDone(): void; onCancel(): void; rename?: boolean; duel?: boolean }) {
  const { player, registerPlayer, renamePlayer } = useGame();
  const [name, setName] = useState(rename ? (player?.name ?? "") : "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const err = rename ? await renamePlayer(name) : await registerPlayer(name);
    setBusy(false);
    if (err) setError(err);
    else onDone();
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-2 text-left">
      <label htmlFor="player-name" className="text-sm font-semibold">
        {rename ? "Change your leaderboard name" : duel ? "Pick your duel and leaderboard name" : "Pick a name for the leaderboard"}
      </label>
      <input
        id="player-name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={16}
        autoFocus
        autoComplete="nickname"
        className="h-11 rounded-lg border-2 border-tile-border bg-surface px-3 focus-visible:border-accent focus-visible:outline-none"
      />
      {!rename && <p className="text-xs text-muted">No account needed. This browser remembers you.</p>}
      {error && <p className="text-sm text-bad">{error}</p>}
      <div className="flex gap-2">
        <ActionButton onClick={onCancel}>Cancel</ActionButton>
        <button type="submit" disabled={busy} className="h-11 flex-1 rounded-lg bg-accent px-4 font-semibold text-white disabled:opacity-60">
          {busy ? "Saving…" : rename ? "Save" : duel ? "Continue" : "Start daily"}
        </button>
      </div>
    </form>
  );
}

/** One day's leaderboard, with your row highlighted. */
export function DailyLeaderboard({ date: initialDate, compact }: { date?: string; compact?: boolean }) {
  const player = useGame((s) => s.player);
  const [date, setDate] = useState(initialDate ?? dailyDate());
  const [board, setBoard] = useState<api.LeaderboardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setBoard(await api.fetchLeaderboard(player, date));
    } catch {
      setError("Couldn't load the leaderboard.");
    }
  }, [player, date]);

  useEffect(() => {
    void load();
  }, [load]);

  const today = dailyDate();
  const rows = board?.date === date ? board.rows : [];
  const shown = compact ? rows.slice(0, 10) : rows;
  const you = board?.you ?? (compact ? (rows.slice(10).find((r) => r.you) ?? null) : null);

  return (
    <section className="flex flex-col gap-2" aria-label={`Daily leaderboard for ${date}`}>
      <div className="flex items-center justify-between text-sm">
        <button onClick={() => setDate(previousDay(date))} className="text-muted underline-offset-2 hover:underline">
          ← Previous day
        </button>
        <span className="font-semibold tabular-nums">{date === today ? "Today" : date}</span>
        <button
          onClick={() => setDate(dailyDate(new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000)))}
          disabled={date >= today}
          className="text-muted underline-offset-2 hover:underline disabled:invisible"
        >
          Next day →
        </button>
      </div>
      {error ? (
        <p className="text-sm text-bad">
          {error}{" "}
          <button onClick={load} className="underline">
            Retry
          </button>
        </p>
      ) : !board || board.date !== date ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted">No finished runs yet.</p>
      ) : (
        <ol className="flex flex-col gap-1 text-sm tabular-nums">
          {shown.map((r) => (
            <Row key={`${r.rank}-${r.name}-${r.finishedAt}`} row={r} />
          ))}
          {you && (
            <>
              <li className="text-center text-muted" aria-hidden>
                ⋯
              </li>
              <Row row={you} />
            </>
          )}
        </ol>
      )}
      {board && board.date === date && (
        <p className="text-xs text-muted">
          {board.rankedCount} {board.rankedCount === 1 ? "player" : "players"} finished
        </p>
      )}
    </section>
  );
}

function Row({ row }: { row: api.BoardRow }) {
  return (
    <li
      className={`grid grid-cols-[2.5rem_1fr_auto_auto] items-center gap-2 rounded-lg px-2 py-1.5 ${
        row.you ? "bg-accent/20 font-semibold" : "bg-surface"
      }`}
    >
      <span className="text-muted">#{row.rank}</span>
      <span className="truncate">
        {row.name}
        {row.you && <span className="ml-1 text-xs text-muted">(you)</span>}
      </span>
      <span title="Levels cleared">
        {row.won ? "★" : ""}
        {row.levelsCleared}/{TOTAL_LEVELS}
      </span>
      <span className="w-14 text-right">{row.totalScore}</span>
    </li>
  );
}

/** Shown under the run summary when a daily run ends: the server's verdict and a shareable line. */
export function DailyResult({ record }: { record: DailyRecord }) {
  const { dailySubmitting, dailyError, submitDaily } = useGame();
  const [copied, setCopied] = useState(false);
  const s = record.submitted;

  const copy = async () => {
    if (!s) return;
    try {
      await navigator.clipboard.writeText(shareText(record.date, s.levelsCleared, s.totalScore, s.rank));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="mt-3 flex flex-col gap-3 text-center text-sm">
      <p className="text-muted">Daily {record.date} · {getStarterDeck(record.run.starterDeck).name} deck</p>
      {s ? (
        s.ranked ? (
          <p className="text-base font-semibold">{s.rank ? `You're #${s.rank} of ${s.rankedCount} today` : "Result recorded"}</p>
        ) : (
          <p className="text-muted">The game's rules changed today, so this run isn&apos;t on the leaderboard.</p>
        )
      ) : dailySubmitting ? (
        <p className="text-muted">Sending your result…</p>
      ) : (
        <p className="text-bad">
          {dailyError ?? "Your result hasn't been sent yet."}{" "}
          <button onClick={() => void submitDaily()} className="underline">
            Try again
          </button>
        </p>
      )}
      {s && (
        <div className="flex justify-center">
          <ActionButton onClick={copy}>{copied ? "Copied!" : "Copy result"}</ActionButton>
        </div>
      )}
      {s && <DailyLeaderboard key={s.rank ?? "unranked"} date={record.date} compact />}
    </div>
  );
}
