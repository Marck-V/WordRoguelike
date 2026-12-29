"use client";

import { useRef, useState } from "react";
import { getStarterDeck, relicName, LEVEL_KINDS, STARTER_DECKS, type StarterDeckId } from "@wr/engine";
import { favoriteRelic } from "@/persistence/stats";
import type { RunRecord } from "@/persistence/types";
import { DailyCard, DailyLeaderboard, NamePrompt } from "./Daily";
import { ActionButton } from "./shared";
import { useGame } from "./store";
import { Duel } from "./Duel";
import { Icon } from "./Icon";
import { RelicBar } from "./Inventory";

type View = "menu" | "decks" | "stats" | "settings" | "leaderboard" | "duel";

export function Home() {
  const [view, setView] = useState<View>(() => new URLSearchParams(location.search).has("duel") ? "duel" : "menu");
  if (view === "duel") return <Duel home={() => setView("menu")} />;
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col gap-6 px-4 py-10">
      {view === "menu" && <Menu onView={setView} />}
      {view === "decks" && <DeckPicker onBack={() => setView("menu")} />}
      {view === "stats" && <StatsView onBack={() => setView("menu")} />}
      {view === "settings" && <SettingsView onBack={() => setView("menu")} />}
      {view === "leaderboard" && <LeaderboardView onBack={() => setView("menu")} />}
    </main>
  );
}

function Menu({ onView }: { onView(view: View): void }) {
  const { save, db, continueRun } = useGame();
  const active = save.activeRun?.run;

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 text-center">
      <div>
        <h1 className="text-4xl font-bold tracking-tight">Word Roguelike</h1>
        <p className="mt-2 text-muted">Combine fragments into words. Hit the target. Don&apos;t run out.</p>
      </div>

      <div className="flex w-full max-w-xs flex-col gap-2">
        <DailyCard onLeaderboard={() => onView("leaderboard")} />
        <ActionButton onClick={() => onView("duel")}><Icon name="duel" /> Head-to-head · Classic Duel</ActionButton>
        {active && (
          <button onClick={continueRun} className="rounded-xl bg-accent px-6 py-3 text-lg font-semibold text-white">
            Continue run
            <span className="block text-xs font-normal opacity-90">
              {getStarterDeck(active.starterDeck).name} deck ·{" "}
              Round {active.round + 1} · {LEVEL_KINDS[active.kindIndex]} level · ◎ {active.currency}
            </span>
          </button>
        )}
        <button
          onClick={() => onView("decks")}
          className={`rounded-xl px-6 py-3 text-lg font-semibold ${active ? "bg-surface-2" : "bg-accent text-white"}`}
        >
          New run
        </button>
        <div className="grid grid-cols-2 gap-2">
          <ActionButton onClick={() => onView("stats")}><Icon name="stats" /> Stats</ActionButton>
          <ActionButton onClick={() => onView("settings")}><Icon name="settings" /> Settings</ActionButton>
        </div>
      </div>

      {!db && (
        <p className="max-w-sm text-sm text-bad">
          This browser isn&apos;t letting the game save, so progress will be lost when you close the tab.
        </p>
      )}

      <ul className="max-w-sm text-left text-sm text-muted">
        <li>• Draw a hand of fragment tiles from your deck and play words from it. Discard to draw new tiles.</li>
        <li>• Each tile is worth points (its letter values). A word scores its tiles&apos; points × the number of tiles. Relics push both higher.</li>
        <li>• Clear a level to earn coins. Shape your deck in the shop. Miss a target and the run ends.</li>
      </ul>
    </div>
  );
}

/**
 * In-page confirmation. Used instead of window.confirm, which some browsers
 * (including embedded ones) block and silently answer "cancel".
 */
function ConfirmPanel(props: { message: string; confirmLabel: string; danger?: boolean; onConfirm(): void; onCancel(): void }) {
  return (
    <div role="alertdialog" aria-label={props.message} className="flex flex-col gap-3 rounded-xl border-2 border-bad/50 bg-bad/10 p-4">
      <p className="text-sm">{props.message}</p>
      <div className="flex gap-2">
        <ActionButton onClick={props.onCancel}>Cancel</ActionButton>
        <button
          onClick={props.onConfirm}
          autoFocus
          className={`h-11 rounded-lg px-4 font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
            props.danger ? "bg-bad" : "bg-accent"
          }`}
        >
          {props.confirmLabel}
        </button>
      </div>
    </div>
  );
}

function DeckPicker({ onBack }: { onBack(): void }) {
  const { save, startRun } = useGame();
  const active = save.activeRun;
  const [pending, setPending] = useState<StarterDeckId | null>(null);

  // With a run in progress, ask first: starting over abandons it.
  const choose = (deck: StarterDeckId) => (active ? setPending(deck) : startRun(deck));

  return (
    <>
      <Header title="Choose a deck" onBack={onBack} />
      <p className="-mt-3 text-sm text-muted">Each deck is 40 fragment tiles built around a kind of word, with its own perk.</p>
      {pending && (
        <ConfirmPanel
          message={`Start a new ${getStarterDeck(pending).name} run? Your current run will end and count as abandoned.`}
          confirmLabel="Start new run"
          onConfirm={() => startRun(pending)}
          onCancel={() => setPending(null)}
        />
      )}
      <div className="grid gap-2">
        {STARTER_DECKS.map((d) => (
          <button
            key={d.id}
            onClick={() => choose(d.id)}
            className="rounded-xl border-2 border-tile-border bg-surface p-4 text-left hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
          >
            <div className="font-semibold">{d.name}</div>
            <div className="text-sm text-muted">{d.description}</div>
          </button>
        ))}
      </div>
    </>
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

function LeaderboardView({ onBack }: { onBack(): void }) {
  const player = useGame((s) => s.player);
  const [renaming, setRenaming] = useState(false);
  return (
    <>
      <Header title="Daily leaderboard" onBack={onBack} />
      {player &&
        (renaming ? (
          <NamePrompt rename onDone={() => setRenaming(false)} onCancel={() => setRenaming(false)} />
        ) : (
          <p className="-mt-3 text-sm text-muted">
            Playing as <b className="text-text">{player.name}</b> ·{" "}
            <button onClick={() => setRenaming(true)} className="underline-offset-2 hover:underline">
              change name
            </button>
          </p>
        ))}
      <DailyLeaderboard />
    </>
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
    ["Favorite relic", favorite ? relicName(favorite) : "—"],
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
          {r.relics.length > 0 ? r.relics.map(relicName).join(", ") : "No relics"}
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

  /** A file chosen for import, waiting for confirmation. */
  const [pendingImport, setPendingImport] = useState<File | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const onImportFile = (file: File | undefined) => {
    if (fileInput.current) fileInput.current.value = "";
    if (file) setPendingImport(file);
  };

  const runImport = async (file: File) => {
    setPendingImport(null);
    const result = await importSave(await file.text());
    setMessage(
      result.ok
        ? { text: ["Save imported.", ...result.warnings].join(" ") }
        : { text: result.error, bad: true },
    );
  };

  const runDelete = async () => {
    setConfirmDelete(false);
    await deleteAllData();
    setMessage({ text: "All local data deleted." });
  };

  return (
    <>
      <Header title="Settings" onBack={onBack} />

      <section className="flex flex-col gap-4 rounded-xl bg-surface p-4">
        <h2 className="text-xs uppercase tracking-wide text-muted">Appearance</h2>
        <div className="grid grid-cols-3 gap-2" role="group" aria-label="Theme">
          {(["system", "light", "dark"] as const).map(theme => (
            <button key={theme} className="appearance-choice capitalize"
              aria-pressed={(save.settings.theme ?? "system") === theme} onClick={() => updateSettings({ theme })}>
              {theme}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Background">
          {[false, true].map(refined => (
            <button key={String(refined)} className="appearance-choice"
              aria-pressed={(save.settings.refined ?? true) === refined} onClick={() => updateSettings({ refined })}>
              {refined ? "Refined" : "Flat"}
            </button>
          ))}
        </div>
        <label className="flex flex-col gap-2">
          <span className="flex justify-between">Paper grain <span>{save.settings.refined === false ? "Off" : (save.settings.grain ?? 2) + "%"}</span></span>
          <input type="range" min="0" max="6" step="0.5" className="accent-[var(--accent)]" value={save.settings.grain ?? 2}
            disabled={save.settings.refined === false} onChange={e => updateSettings({ grain: e.target.valueAsNumber })} />
        </label>
        <label className="flex justify-between">Compact relic icons
          <input type="checkbox" checked={save.settings.compactRelics ?? false}
            className="h-5 w-5 accent-[var(--accent)]" onChange={e => updateSettings({ compactRelics: e.target.checked })} />
        </label>
        <RelicBar relics={["gerund", "open-vowel", "rule-of-three", "goldsmith", "long-game"]} slots={5} />
      </section>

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
            onChange={(e) => onImportFile(e.target.files?.[0])}
          />
        </div>
        {pendingImport && (
          <ConfirmPanel
            message={`Import "${pendingImport.name}"? This replaces all progress on this device, including any run in progress.`}
            confirmLabel="Import"
            onConfirm={() => void runImport(pendingImport)}
            onCancel={() => setPendingImport(null)}
          />
        )}
        {confirmDelete ? (
          <ConfirmPanel
            message="Delete your run in progress, history, stats and settings on this device? This can't be undone."
            confirmLabel="Delete everything"
            danger
            onConfirm={() => void runDelete()}
            onCancel={() => setConfirmDelete(false)}
          />
        ) : (
          <button onClick={() => setConfirmDelete(true)} className="self-start text-sm text-bad underline-offset-2 hover:underline">
            Delete all local data
          </button>
        )}
        {message && (
          <p role="status" className={`text-sm ${message.bad ? "text-bad" : "text-good"}`}>
            {message.text}
          </p>
        )}
      </section>
    </>
  );
}
