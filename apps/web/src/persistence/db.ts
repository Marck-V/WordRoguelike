// IndexedDB storage for the local save: the active run, run history,
// stats, settings and relic unlocks.
import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import {
  DEFAULT_SETTINGS,
  EMPTY_STATS,
  type ActiveRunRecord,
  type RunRecord,
  type SaveData,
  type Settings,
  type Stats,
  type Unlock,
} from "./types";

interface SaveSchema extends DBSchema {
  kv: {
    key: "activeRun" | "stats" | "settings";
    value: ActiveRunRecord | Stats | Settings;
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
  return {
    activeRun: activeRun ?? null,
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
  await Promise.all([kv.clear(), history.clear(), unlocks.clear()]);
  await Promise.all([
    data.activeRun ? kv.put(data.activeRun, "activeRun") : Promise.resolve(),
    kv.put(data.stats, "stats"),
    kv.put(data.settings, "settings"),
    ...data.history.map((r) => history.add(r)),
    ...data.unlocks.map((u) => unlocks.put(u)),
    tx.done,
  ]);
}
