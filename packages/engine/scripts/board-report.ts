// Generates many boards and prints quality and timing distributions, plus a
// few sample boards for eyeballing. Usage: npm run board:report -- [count] [samples]
import { generateBoard, type Board } from "../src";
import { loadData } from "../test/load-data";

const count = Number(process.argv[2] ?? 10000);
const samples = Number(process.argv[3] ?? 3);

const { dict, targets } = loadData();
const boards: Board[] = [];
const times: number[] = [];

for (let i = 0; i < count; i++) {
  const start = performance.now();
  boards.push(generateBoard(dict, targets, { seed: `report-${i}` }));
  times.push(performance.now() - start);
}

const pct = (values: number[], p: number) => {
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]!;
};
const row = (label: string, values: number[], digits = 1) =>
  console.log(
    label.padEnd(16) +
      [5, 25, 50, 75, 95].map((p) => `p${p}=${pct(values, p).toFixed(digits)}`.padEnd(12)).join(""),
  );

const invalid = boards.filter((b) => !b.valid).length;
console.log(`boards: ${count}, invalid: ${invalid} (${((invalid / count) * 100).toFixed(2)}%)\n`);
row("extra words", boards.map((b) => b.stats.extraWords), 0);
row("weighted extra", boards.map((b) => b.stats.weightedExtraWords));
row("cross words", boards.map((b) => b.stats.crossWords), 0);
row("dead tiles", boards.map((b) => b.stats.deadTiles), 0);
row("max hub share", boards.map((b) => b.stats.maxHubShare), 2);
row("attempts", boards.map((b) => b.attempts), 0);
row("gen time (ms)", times);

for (const board of boards.slice(0, samples)) {
  console.log("\n" + "-".repeat(60));
  console.log("targets: " + board.targets.map((t) => t.tileIds.map((id) => board.tiles[id]!.text).join("|")).join("  "));
  console.log("tiles:   " + board.tiles.map((t) => t.text).join(" "));
  const extras = board.words.filter((w) => !w.isTarget);
  console.log(`extra (${extras.length}): ` + extras.map((w) => (w.common ? w.word : `(${w.word})`)).join(", "));
}
