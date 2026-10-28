"use client";

import { useRef, useState } from "react";
import { getRelic, LEVEL_KINDS } from "@wr/engine";
import { favoriteRelic } from "@/persistence/stats";
import type { RunRecord } from "@/persistence/types";
import { ActionButton } from "./LevelView";
import { useGame } from "./store";

type View = "menu" | "stats" | "settings";

export function Home() {
  const [view, setView] = useState<View>("menu");
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col gap-6 px-4 py-10">
      {view === "menu" && <Menu onView={setView} />}
      {view === "stats" && <StatsView onBack={() => setView("menu")} />}
      {view === "settings" && <SettingsView onBack={() => setView("menu")} />}
    </main>
  );
}

function Menu({ onView }: { onView(view: View): void }) {
  const { save, db, startRun, continueRun } = useGame();
  const active = save.activeRun?.run;

  const onNewRun = () => {
    if (active && !window.confirm("Start a new run? Your current run will end and count as abandoned.")) return;
    startRun();
  };

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 text-center">
      <div>
        <h1 className="text-4xl font-bold tracking-tight">Word Roguelike</h1>
        <p className="mt-2 text-muted">Combine fragments into words. Hit the target. Don&apos;t run out.</p>
      </div>

      <div className="flex w-full max-w-xs flex-col gap-2">
        {active && (
          <button onClick={continueRun} className="rounded-xl bg-accent px-6 py-3 text-lg font-semibold text-white">
            Continue run
            <span className="block text-xs font-normal opacity-90">
              Round {active.round + 1} · {LEVEL_KINDS[active.kindIndex]} level · ◎ {active.currency}
            </span>
          </button>
        )}
        <button
          onClick={onNewRun}
          className={`rounded-xl px-6 py-3 text-lg font-semibold ${active ? "bg-surface-2" : "bg-accent text-white"}`}
        >
          New run
        </button>
        <div className="grid grid-cols-2 gap-2">
          <ActionButton onClick={() => onView("stats")}>Stats</ActionButton>
          <ActionButton onClick={() => onView("settings")}>Settings</ActionButton>
        </div>
      </div>

      {!db && (
        <p className="max-w-sm text-sm text-bad">
          This browser isn&apos;t letting the game save, so progress will be lost when you close the tab.
        </p>
      )}

      <ul className="max-w-sm text-left text-sm text-muted">
        <li>• Each round has a small, big and boss level. Targets rise every round.</li>
        <li>• Words score 1, 2, 4 or 8 points for 1–4 tiles. Hidden 4-tile words score a bonus.</li>
        <li>• Clear a level to earn coins for the shop. Miss a target and the run ends.</li>
      </ul>
    </div>
  );
}

function Header({ title, onBack }: { title: string; onBack(): void }) {
  return (
    <header className="flex items-center justify-between">
      <h1 className="text-2xl font-bold">{title}</h1>
      <button onClick={onBack} className="text-sm text-muted underline-offset-2 hover:underline">
        ← Back
      </button>
    </header>
  );
}

function StatsView({ onBack }: { onBack(): void }) {
  const { stats, history } = useGame((s) => s.save);
  const favorite = favoriteRelic(stats);
  const recent = history.slice().reverse().slice(0, 25);

  const tiles: [string, string][] = [
    ["Runs", String(stats.totalRuns)],
    ["Wins", String(stats.wins)],
    ["Best score", String(stats.bestScore)],
    ["Best round", stats.bestRound ? String(stats.bestRound) : "—"],
    ["Words found", String(stats.totalWordsFound)],
    ["Levels cleared", String(stats.totalLevelsCleared)],
    ["Best word", stats.bestWord ? `${stats.bestWord.word} (${stats.bestWord.score})` : "—"],
    ["Favorite relic", favorite ? getRelic(favorite).name : "—"],
  ];

  return (
    <>
      <Header title="Stats" onBack={onBack} />
      <dl className="grid grid-cols-2 gap-2">
        {tiles.map(([label, value]) => (
          <div key={label} className="rounded-xl bg-surface p-3">
            <dt className="text-xs uppercase tracking-wide text-muted">{label}</dt>
            <dd className="truncate text-xl font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <section aria-label="Run history" className="flex flex-col gap-2">
        <h2 className="text-xs uppercase tracking-wide text-muted">Recent runs</h2>
        {recent.length === 0 && <p className="text-sm text-muted">No finished runs yet.</p>}
        {recent.map((r, i) => (
          <HistoryRow key={`${r.endedAt}-${i}`} record={r} />
        ))}
      </section>
    </>
  );
}

function HistoryRow({ record: r }: { record: RunRecord }) {
  const outcome = r.won ? "Won" : r.abandoned ? "Abandoned" : "Lost";
  return (
    <div className="rounded-xl bg-surface p-3 text-sm">
      <div className="flex items-baseline justify-between gap-2">
        <span className={`font-semibold ${r.won ? "text-good" : r.abandoned ? "text-muted" : "text-bad"}`}>
          {outcome} · round {r.roundReached}
        </span>
        <span className="tabular-nums">{r.totalScore} pts</span>
      </div>
      <div className="mt-1 flex justify-between gap-2 text-xs text-muted">
        <span className="truncate">
          {r.relics.length > 0 ? r.relics.map((id) => getRelic(id).name).join(", ") : "No relics"}
          {r.bestWord && ` · best: ${r.bestWord.word}`}
        </span>
        <span className="shrink-0">{new Date(r.endedAt).toLocaleDateString()}</span>
      </div>
    </div>
  );
}

function SettingsView({ onBack }: { onBack(): void }) {
  const { save, updateSettings, exportSave, importSave, deleteAllData } = useGame();
  const fileInput = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);

  const onExport = () => {
    const blob = new Blob([JSON.stringify(exportSave(), null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `word-roguelike-save-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setMessage({ text: "Save downloaded." });
  };

  const onImportFile = async (file: File | undefined) => {
    if (fileInput.current) fileInput.current.value = "";
    if (!file) return;
    if (!window.confirm("Importing replaces all progress on this device, including any run in progress. Continue?")) return;
    const result = await importSave(await file.text());
    setMessage(
      result.ok
        ? { text: ["Save imported.", ...result.warnings].join(" ") }
        : { text: result.error, bad: true },
    );
  };

  const onDelete = async () => {
    if (!window.confirm("Delete your run in progress, history, stats and settings on this device? This can't be undone.")) return;
    await deleteAllData();
    setMessage({ text: "All local data deleted." });
  };

  return (
    <>
      <Header title="Settings" onBack={onBack} />

      <section className="flex flex-col gap-3 rounded-xl bg-surface p-4">
        <h2 className="text-xs uppercase tracking-wide text-muted">Sound</h2>
        <label className="flex items-start justify-between gap-4">
          <span>
            <span className="font-medium">Sound effects</span>
            <span className="block text-sm text-muted">Also available as the speaker button during a run.</span>
          </span>
          <input
            type="checkbox"
            className="mt-1 h-5 w-5 accent-[var(--accent)]"
            checked={save.settings.sound}
            onChange={(e) => updateSettings({ sound: e.target.checked })}
          />
        </label>
      </section>

      <section className="flex flex-col gap-3 rounded-xl bg-surface p-4">
        <h2 className="text-xs uppercase tracking-wide text-muted">Accessibility</h2>
        <label className="flex items-start justify-between gap-4">
          <span>
            <span className="font-medium">Boss time limits</span>
            <span className="block text-sm text-muted">Turn off to remove the countdown on timed boss levels.</span>
          </span>
          <input
            type="checkbox"
            className="mt-1 h-5 w-5 accent-[var(--accent)]"
            checked={save.settings.bossTimeLimits}
            onChange={(e) => updateSettings({ bossTimeLimits: e.target.checked })}
          />
        </label>
      </section>

      <section className="flex flex-col gap-3 rounded-xl bg-surface p-4">
        <h2 className="text-xs uppercase tracking-wide text-muted">Your save</h2>
        <p className="text-sm text-muted">
          Progress is stored in this browser. Export it to back it up or move it to another device.
        </p>
        <div className="flex flex-wrap gap-2">
          <ActionButton onClick={onExport}>Export save</ActionButton>
          <ActionButton onClick={() => fileInput.current?.click()}>Import save</ActionButton>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => void onImportFile(e.target.files?.[0])}
          />
        </div>
        <button onClick={() => void onDelete()} className="self-start text-sm text-bad underline-offset-2 hover:underline">
          Delete all local data
        </button>
        {message && (
          <p role="status" className={`text-sm ${message.bad ? "text-bad" : "text-good"}`}>
            {message.text}
          </p>
        )}
      </section>
    </>
  );
}
