// Calls to the daily-run API. Every function throws ApiError on a non-2xx reply.
import type { DeckRunAction } from "@wr/engine";
import type { PlayerIdentity } from "@/persistence/types";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly body: unknown,
  ) {
    super(code);
  }
}

export async function call<T>(path: string, init: RequestInit & { player?: PlayerIdentity | null } = {}): Promise<T> {
  const { player, ...rest } = init;
  const res = await fetch(path, {
    ...rest,
    headers: {
      ...(rest.body ? { "Content-Type": "application/json" } : {}),
      ...(player ? { Authorization: `Bearer ${player.id}.${player.token}` } : {}),
    },
  });
  const body = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) throw new ApiError(res.status, (body as { error?: string } | null)?.error ?? "network", body);
  return body as T;
}

export interface DailyResult {
  finishedAt: number;
  levelsCleared: number;
  totalScore: number;
  won: boolean;
  bestWord: { word: string; score: number } | null;
  ranked: boolean;
}

export interface StartResponse {
  date: string;
  seed: string;
  rulesVersion: number;
  ranked: boolean;
  startedAt: number;
  result: DailyResult | null;
}

export interface StatusResponse {
  date: string;
  started: boolean;
  result: DailyResult | null;
  rank: number | null;
  rankedCount: number;
}

export interface SubmitResponse {
  result: DailyResult;
  rank: number | null;
  rankedCount: number;
}

export interface BoardRow {
  rank: number;
  name: string;
  levelsCleared: number;
  totalScore: number;
  won: boolean;
  bestWord: { word: string; score: number } | null;
  finishedAt: number;
  you: boolean;
}

export interface LeaderboardResponse {
  date: string;
  rows: BoardRow[];
  /** Your row when you're ranked below the rows shown. */
  you: BoardRow | null;
  rankedCount: number;
}

export const createPlayer = (name: string) =>
  call<{ id: string; token: string; name: string }>("/api/players", { method: "POST", body: JSON.stringify({ name }) });

export const renamePlayer = (player: PlayerIdentity, name: string) =>
  call<{ name: string }>("/api/players/me", { method: "PATCH", body: JSON.stringify({ name }), player });

export const startDaily = (player: PlayerIdentity) => call<StartResponse>("/api/daily/start", { method: "POST", player });

export const dailyStatus = (player: PlayerIdentity | null) => call<StatusResponse>("/api/daily/status", { player });

export const submitDaily = (player: PlayerIdentity, date: string, actions: DeckRunAction[]) =>
  call<SubmitResponse>("/api/daily/submit", { method: "POST", body: JSON.stringify({ date, actions }), player });

export const fetchLeaderboard = (player: PlayerIdentity | null, date?: string) =>
  call<LeaderboardResponse>(`/api/daily/leaderboard${date ? `?date=${date}` : ""}`, { player });

/** Words for the server's error codes. */
export const API_ERROR_TEXT: Record<string, string> = {
  "too-short": "Names need at least 3 characters.",
  "too-long": "Names can be at most 16 characters.",
  "bad-characters": "Use letters, numbers, spaces, - or _.",
  "not-allowed": "Please pick a different name.",
  "rate-limited": "Too many tries. Wait a bit and try again.",
  unauthorized: "This browser's leaderboard identity wasn't recognized.",
  network: "Couldn't reach the server.",
};
