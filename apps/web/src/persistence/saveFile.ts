// Export/import of the whole local save as a JSON file. Imported files are
// untrusted, so every field is checked before anything is written.
import {
  DEFAULT_SETTINGS,
  EMPTY_STATS,
  type ActiveRunRecord,
  type RunRecord,
  type SaveData,
  type Stats,
} from "./types";

export const SAVE_FORMAT = "word-roguelike-save";
export const SAVE_VERSION = 1;

export interface SaveFile extends SaveData {
  format: typeof SAVE_FORMAT;
  version: number;
  exportedAt: number;
}

export function buildSaveFile(data: SaveData, now: number): SaveFile {
  return { format: SAVE_FORMAT, version: SAVE_VERSION, exportedAt: now, ...data };
}

export type ParseResult = { ok: true; data: SaveData; warnings: string[] } | { ok: false; error: string };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isString = (v: unknown): v is string => typeof v === "string";
const isWord = (v: unknown) => v === null || (isObject(v) && isString(v.word) && isNumber(v.score));

function isRunRecord(v: unknown): v is RunRecord {
  return (
    isObject(v) &&
    isString(v.seed) &&
    typeof v.won === "boolean" &&
    typeof v.abandoned === "boolean" &&
    isNumber(v.totalScore) &&
    isNumber(v.roundReached) &&
    isNumber(v.levelsCleared) &&
    isNumber(v.wordsFound) &&
    Array.isArray(v.relics) &&
    v.relics.every(isString) &&
    isWord(v.bestWord) &&
    isNumber(v.startedAt) &&
    isNumber(v.endedAt) &&
    isString(v.dictVersion) &&
    (v.mode === undefined || v.mode === "board" || v.mode === "deck") &&
    (v.starterDeck === undefined || isString(v.starterDeck))
  );
}

const isTile = (t: unknown) => isObject(t) && isNumber(t.id) && isString(t.text);
const isIdList = (v: unknown) => Array.isArray(v) && v.every(isNumber);

const RUN_PHASES = new Set(["level", "cleared", "shop", "won", "lost"]);

/** Structural check of a saved run; deep enough that the game can render and continue it. */
function isActiveRun(v: unknown): v is ActiveRunRecord {
  if (!isObject(v) || !isNumber(v.startedAt) || !isNumber(v.levelElapsedMs) || !isString(v.dictVersion)) return false;
  const run = v.run;
  if (!isObject(run) || !isString(run.seed) || !isString(run.phase) || !RUN_PHASES.has(run.phase)) return false;
  if (!isNumber(run.round) || !isNumber(run.kindIndex) || !isNumber(run.currency)) return false;
  if (!Array.isArray(run.relics) || !Array.isArray(run.consumables) || !Array.isArray(run.history)) return false;
  const level = run.level;
  if (!isObject(level)) return false;
  if (run.mode !== "deck") return false;
  if (!Array.isArray(run.deck) || !run.deck.every(isTile) || !isString(run.starterDeck)) return false;
  if (!isObject(level.tiles) || !Object.values(level.tiles).every(isTile)) return false;
  return isIdList(level.hand) && isIdList(level.drawPile) && isIdList(level.selected);
}

/** A run in progress from the removed board mode. */
const isBoardRun = (v: unknown) => isObject(v) && isObject(v.run) && v.run.mode !== "deck" && isObject(v.run.level) && "board" in v.run.level;

export function parseSaveFile(text: string): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "That file isn't valid JSON." };
  }
  if (!isObject(raw) || raw.format !== SAVE_FORMAT) return { ok: false, error: "That isn't a Word Roguelike save file." };
  if (!isNumber(raw.version) || raw.version > SAVE_VERSION) {
    return { ok: false, error: "That save was made by a newer version of the game." };
  }

  const warnings: string[] = [];

  const history = Array.isArray(raw.history) ? raw.history.filter(isRunRecord) : [];
  const droppedRuns = (Array.isArray(raw.history) ? raw.history.length : 0) - history.length;
  if (droppedRuns > 0) warnings.push(`Skipped ${droppedRuns} unreadable run${droppedRuns > 1 ? "s" : ""} in history.`);

  let activeRun: ActiveRunRecord | null = null;
  if (raw.activeRun != null) {
    if (isActiveRun(raw.activeRun)) activeRun = raw.activeRun;
    else if (isBoardRun(raw.activeRun)) warnings.push("The run in progress was a board-mode run, which the game no longer has, so it was skipped.");
    else warnings.push("The run in progress couldn't be read, so it was skipped.");
  }

  const stats: Stats = { ...EMPTY_STATS, relicPicks: {} };
  if (isObject(raw.stats)) {
    for (const key of STAT_NUMBERS) {
      const value = raw.stats[key];
      if (isNumber(value)) stats[key] = value;
    }
    if (isWord(raw.stats.bestWord)) stats.bestWord = raw.stats.bestWord as Stats["bestWord"];
    if (isObject(raw.stats.relicPicks)) stats.relicPicks = pickNumbers(raw.stats.relicPicks);
  }

  const settings = { ...DEFAULT_SETTINGS };
  if (isObject(raw.settings)) {
    if (typeof raw.settings.bossTimeLimits === "boolean") settings.bossTimeLimits = raw.settings.bossTimeLimits;
    if (typeof raw.settings.sound === "boolean") settings.sound = raw.settings.sound;
    const { theme, compactRelics, refined, grain } = raw.settings;
    if (theme === "light" || theme === "dark" || theme === "system") settings.theme = theme;
    if (typeof compactRelics === "boolean") settings.compactRelics = compactRelics;
    if (typeof refined === "boolean") settings.refined = refined;
    if (isNumber(grain) && grain >= 0 && grain <= 6) settings.grain = grain;
  }

  const unlocks = Array.isArray(raw.unlocks)
    ? raw.unlocks.filter((u): u is SaveData["unlocks"][number] => isObject(u) && isString(u.relicId) && isNumber(u.unlockedAt))
    : [];

  return { ok: true, data: { activeRun, history, stats, settings, unlocks }, warnings };
}

const STAT_NUMBERS = ["totalRuns", "wins", "bestScore", "bestRound", "totalWordsFound", "totalLevelsCleared"] as const;

function pickNumbers(obj: Record<string, unknown>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(obj)) if (isNumber(v)) out[k] = v;
  return out;
}
