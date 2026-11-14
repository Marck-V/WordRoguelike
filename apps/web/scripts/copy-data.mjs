// Copies the built word data into public/ so the browser can fetch it.
import { cpSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "..", "..", "packages", "words", "data");
const dest = join(root, "public", "data");

mkdirSync(dest, { recursive: true });
for (const name of ["accept.txt", "common.txt", "targets.json", "meta.json", "blocklist.txt"]) {
  cpSync(join(src, name), join(dest, name));
}
