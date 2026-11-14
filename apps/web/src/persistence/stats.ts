import { summarizeDeckRun, type DeckRunState } from "@wr/engine";
import type { RunRecord, Stats, Unlock } from "./types";

export function recordFromRun(
  run: DeckRunState,
  opts: { startedAt: number; endedAt: number; dictVersion: string; abandoned?: boolean },
): RunRecord {
  const summary = summarizeDeckRun(run);
  return {
    seed: run.seed,
    mode: "deck",
    starterDeck: run.starterDeck,
    won: run.phase === "won",
    abandoned: opts.abandoned ?? false,
    totalScore: summary.totalScore,
    roundReached: summary.roundReached,
    levelsCleared: summary.levelsCleared,
    wordsFound: summary.wordsFound,
    relics: run.relics.slice(),
    bestWord: summary.bestWord,
    startedAt: opts.startedAt,
    endedAt: opts.endedAt,
    dictVersion: opts.dictVersion,
  };
}

export function applyRunToStats(stats: Stats, record: RunRecord): Stats {
  const relicPicks = { ...stats.relicPicks };
  for (const id of record.relics) relicPicks[id] = (relicPicks[id] ?? 0) + 1;
  const bestWord =
    record.bestWord && (!stats.bestWord || record.bestWord.score > stats.bestWord.score)
      ? record.bestWord
      : stats.bestWord;
  return {
    totalRuns: stats.totalRuns + 1,
    wins: stats.wins + (record.won ? 1 : 0),
    bestScore: Math.max(stats.bestScore, record.totalScore),
    bestRound: Math.max(stats.bestRound, record.roundReached),
    totalWordsFound: stats.totalWordsFound + record.wordsFound,
    totalLevelsCleared: stats.totalLevelsCleared + record.levelsCleared,
    bestWord,
    relicPicks,
  };
}

/** The most-held relic, or null before any run with relics. Ties go to the first id alphabetically. */
export function favoriteRelic(stats: Stats): string | null {
  const entries = Object.entries(stats.relicPicks).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return entries[0]?.[0] ?? null;
}

/** Relics in `owned` not yet unlocked, stamped with `now`. */
export function newUnlocks(unlocks: readonly Unlock[], owned: readonly string[], now: number): Unlock[] {
  const known = new Set(unlocks.map((u) => u.relicId));
  return owned.filter((id) => !known.has(id)).map((relicId) => ({ relicId, unlockedAt: now }));
}
