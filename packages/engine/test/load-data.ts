// Node-only loader for the built word data, shared by tests and scripts.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createDictionary, parseWordList, type Dictionary, type TargetEntry } from "../src";

const DATA = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "words", "data");
const read = (name: string) => readFileSync(join(DATA, name), "utf8");

let cached: { dict: Dictionary; targets: TargetEntry[] } | undefined;

export function loadData() {
  if (!cached) {
    const meta = JSON.parse(read("meta.json")) as { dictVersion: string };
    cached = {
      dict: createDictionary({
        accept: parseWordList(read("accept.txt")),
        common: parseWordList(read("common.txt")),
        version: meta.dictVersion,
      }),
      targets: JSON.parse(read("targets.json")) as TargetEntry[],
    };
  }
  return cached;
}
