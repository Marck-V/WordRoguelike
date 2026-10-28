import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "data");

export const dataPath = (name: string) => join(DATA_DIR, name);

export const readWords = (name: string) =>
  readFileSync(dataPath(name), "utf8").split("\n").map((w) => w.trim()).filter(Boolean);
