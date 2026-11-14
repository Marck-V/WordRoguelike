// The word data on the server, loaded once per instance for replaying runs.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createDictionary, parseWordList, type DeckRunContext, type TargetEntry } from "@wr/engine";

/** `npm run copy-data` puts the word files in public/data; next.config.ts bundles them with the API routes. */
export const DEFAULT_DATA_DIR = join(process.cwd(), "public", "data");

export interface ServerWords {
  ctx: DeckRunContext;
  dictVersion: string;
  blocklist: ReadonlySet<string>;
}

const cache = new Map<string, Promise<ServerWords>>();

export function loadWords(dir: string = DEFAULT_DATA_DIR): Promise<ServerWords> {
  let loading = cache.get(dir);
  if (!loading) {
    loading = (async () => {
      // next.config.ts lists the word files for bundling, so the tracer needn't follow this path (it would pull in the whole project).
      const read = (name: string) => readFile(/*turbopackIgnore: true*/ join(/*turbopackIgnore: true*/ dir, name), "utf8");
      const [accept, common, targets, meta, blocklist] = await Promise.all([
        read("accept.txt"),
        read("common.txt"),
        read("targets.json"),
        read("meta.json"),
        read("blocklist.txt").catch(() => ""),
      ]);
      const { dictVersion } = JSON.parse(meta) as { dictVersion: string };
      return {
        ctx: {
          dict: createDictionary({ accept: parseWordList(accept), common: parseWordList(common), version: dictVersion }),
          targets: JSON.parse(targets) as TargetEntry[],
        },
        dictVersion,
        blocklist: new Set(parseWordList(blocklist).filter((w) => !w.startsWith("#")).map((w) => w.toLowerCase())),
      };
    })();
    cache.set(dir, loading);
    loading.catch(() => cache.delete(dir));
  }
  return loading;
}
