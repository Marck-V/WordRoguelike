// IndexedDB storage for the local save: the active run, run history,
// stats, settings and relic unlocks.
import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import {
  DEFAULT_SETTINGS,
  EMPTY_STATS,
  isDeckRun,
  type ActiveRunRecord,
  type DailyRecord,
  type PlayerIdentity,
  type RunRecord,
  type SaveData,
  type Settings,
  type Stats,
  type Unlock,
} from "./types";

interface SaveSchema extends DBSchema {
  kv: {
    key: "activeRun" | "stats" | "settings" | "daily" | "player";
    value: ActiveRunRecord | Stats | Settings | DailyRecord | PlayerIdentity;
  };
  history: { key: number; value: RunRecord };
  unlocks: { key: string; value: Unlock };
}

export type SaveDb = IDBPDatabase<SaveSchema>;

export function openSaveDb(name = "word-roguelike"): Promise<SaveDb> {
  return openDB<SaveSchema>(name, 1, {
    upgrade(db) {
      db.createObjectStore("kv");
      db.createObjectStore("history", { autoIncrement: true });
      db.createObjectStore("unlocks", { keyPath: "relicId" });
    },
  });
}

export async function loadSave(db: SaveDb): Promise<SaveData> {
  const tx = db.transaction(["kv", "history", "unlocks"]);
  const [activeRun, stats, settings, history, unlocks] = await Promise.all([
    tx.objectStore("kv").get("activeRun") as Promise<ActiveRunRecord | undefined>,
    tx.objectStore("kv").get("stats") as Promise<Stats | undefined>,
    tx.objectStore("kv").get("settings") as Promise<Settings | undefined>,
    tx.objectStore("history").getAll(),
    tx.objectStore("unlocks").getAll(),
  ]);
  await tx.done;
  // Board mode was removed; a board run saved before then can't be continued.
  const keep = activeRun && isDeckRun(activeRun.run) ? activeRun : null;
  if (activeRun && !keep) await db.delete("kv", "activeRun");
  return {
    activeRun: keep,
    stats: { ...EMPTY_STATS, ...stats },
    settings: { ...DEFAULT_SETTINGS, ...settings },
    history,
    unlocks,
  };
}

export async function putActiveRun(db: SaveDb, record: ActiveRunRecord | null): Promise<void> {
  if (record) await db.put("kv", record, "activeRun");
  else await db.delete("kv", "activeRun");
}

/** Records a finished run and clears the active run in one transaction. */
export async function finishRun(db: SaveDb, record: RunRecord, stats: Stats): Promise<void> {
  const tx = db.transaction(["kv", "history"], "readwrite");
  await Promise.all([
    tx.objectStore("history").add(record),
    tx.objectStore("kv").put(stats, "stats"),
    tx.objectStore("kv").delete("activeRun"),
    tx.done,
  ]);
}

export async function putSettings(db: SaveDb, settings: Settings): Promise<void> {
  await db.put("kv", settings, "settings");
}

export async function addUnlocks(db: SaveDb, unlocks: readonly Unlock[]): Promise<void> {
  if (unlocks.length === 0) return;
  const tx = db.transaction("unlocks", "readwrite");
  await Promise.all([...unlocks.map((u) => tx.store.put(u)), tx.done]);
}

/** Replaces everything stored with `data`, e.g. after importing a save file. */
export async function replaceSave(db: SaveDb, data: SaveData): Promise<void> {
  const tx = db.transaction(["kv", "history", "unlocks"], "readwrite");
  const kv = tx.objectStore("kv");
  const history = tx.objectStore("history");
  const unlocks = tx.objectStore("unlocks");
  // Only the save's own keys: importing a save keeps this browser's daily run and leaderboard identity.
  await Promise.all([kv.delete("activeRun"), kv.delete("stats"), kv.delete("settings"), history.clear(), unlocks.clear()]);
  await Promise.all([
    data.activeRun ? kv.put(data.activeRun, "activeRun") : Promise.resolve(),
    kv.put(data.stats, "stats"),
    kv.put(data.settings, "settings"),
    ...data.history.map((r) => history.add(r)),
    ...data.unlocks.map((u) => unlocks.put(u)),
    tx.done,
  ]);
}

/** The daily run and leaderboard identity live outside SaveData, so save files never carry the player's token. */
export async function loadDaily(db: SaveDb): Promise<{ daily: DailyRecord | null; player: PlayerIdentity | null }> {
  const [daily, player] = await Promise.all([
    db.get("kv", "daily") as Promise<DailyRecord | undefined>,
    db.get("kv", "player") as Promise<PlayerIdentity | undefined>,
  ]);
  return { daily: daily ?? null, player: player ?? null };
}

export async function putDaily(db: SaveDb, daily: DailyRecord): Promise<void> {
  await db.put("kv", daily, "daily");
}

export async function putPlayer(db: SaveDb, player: PlayerIdentity): Promise<void> {
  await db.put("kv", player, "player");
}

/** Forgets the daily run and leaderboard identity (part of deleting all data). */
export async function clearDaily(db: SaveDb): Promise<void> {
  await Promise.all([db.delete("kv", "daily"), db.delete("kv", "player")]);
}
