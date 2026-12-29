"use client";

import { useEffect, useRef, useState } from "react";
import {
  deckRunReducer,
  getStarterDeck,
  relicName,
  RULES_VERSION,
  STARTER_DECKS,
  summarizeDeckRun,
  type DeckRunAction,
  type DeckRunState,
} from "@wr/engine";
import type { DuelEntry, DuelView } from "@/server/duel";
import type { PlayerIdentity } from "@/persistence/types";
import { API_ERROR_TEXT, ApiError, call } from "./api";
import { NamePrompt } from "./Daily";
import { DeckRunScreen } from "./DeckRunScreen";
import { ActionButton } from "./shared";
import { useGame } from "./store";
import { useRunSounds } from "./useRunSounds";

const panel = "rounded-2xl border border-tile-border bg-surface p-4 flex flex-col gap-3";
const column = "mx-auto flex max-w-xl flex-col gap-4 px-4 pt-5";
const field = "w-full rounded-xl bg-surface-2 px-3 py-3";
const message = (e: unknown) =>
  e instanceof ApiError && e.status < 500 ? (API_ERROR_TEXT[e.code] ?? e.code) : "Connection lost. Try again.";

function request<T = DuelView>(player: PlayerIdentity, body: object) {
  return call<T>("/api/duel", {
    player,
    method: "POST",
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  });
}

export function Duel({ home }: { home(): void }) {
  const player = useGame((s) => s.player);
  const [code, setCode] = useState("");
  function open(next: string) {
    history.replaceState(null, "", location.pathname + (next ? "?duel=" + next : ""));
    setCode(next);
  }
  function back() {
    open("");
    home();
  }
  if (!player)
    return (
      <div className={column}>
        <h1 className="text-2xl font-bold">Classic Duel</h1>
        <NamePrompt duel onDone={() => {}} onCancel={back} />
      </div>
    );
  if (!code) return <Lobby player={player} open={open} home={back} />;
  return <Match key={code} player={player} code={code} open={open} home={back} />;
}

type Props = { player: PlayerIdentity; open(code: string): void; home(): void };

function Lobby({ player, open, home }: Props) {
  const [deck, setDeck] = useState("random");
  const [code, setCode] = useState(() => new URLSearchParams(location.search).get("duel")?.toUpperCase() ?? "");
  const [entries, setEntries] = useState<DuelEntry[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void request<DuelEntry[]>(player, { op: "list" })
      .then(setEntries)
      .catch((e) => setError(message(e)));
  }, [player]);
  async function enter(op: string) {
    setBusy(true);
    try {
      open((await request(player, { op, deck, code })).code);
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  }
  return (
    <main className={column + " pb-8"}>
      <header className="flex items-center justify-between">
        <button onClick={home}>← Home</button>
        <span className="text-sm text-muted">{player.name}</span>
      </header>
      <h1 className="text-3xl font-bold">Classic Duel</h1>
      <p className="text-muted">
        Same deck, same seed. Clear more levels to win. Total points break ties. Take your time.
      </p>
      <section className={panel}>
        <label htmlFor="room" className="font-bold">
          Join a friend
        </label>
        <div className="flex gap-2">
          <input
            id="room"
            className={field + " min-w-0 font-mono tracking-widest"}
            placeholder="Room code"
            value={code}
            maxLength={8}
            onChange={(e) => setCode(e.target.value.trim().toUpperCase())}
          />
          <ActionButton primary disabled={busy || code.length !== 8} onClick={() => enter("join")}>
            Join
          </ActionButton>
        </div>
      </section>
      <section className={panel}>
        <label htmlFor="starter" className="font-bold">
          Host a private duel
        </label>
        <select id="starter" className={field} value={deck} onChange={(e) => setDeck(e.target.value)}>
          <option value="random">Random starter deck</option>
          {STARTER_DECKS.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <ActionButton disabled={busy} primary onClick={() => enter("create")}>
          Create room
        </ActionButton>
      </section>
      {error && (
        <p role="alert" className="text-bad">
          {error}
        </p>
      )}
      {entries.length > 0 && (
        <section className={panel}>
          <h2 className="font-bold">Recent duels</h2>
          {entries.map((e) => (
            <button
              key={e.code}
              disabled={busy}
              className="flex items-center justify-between border-t border-tile-border pt-3 text-left"
              onClick={() => open(e.code)}
            >
              <span>
                {e.opponent ?? "Waiting for a friend"}
                <small className="block text-muted">
                  {getStarterDeck(e.deck).name} · {e.code}
                </small>
              </span>
              <strong>{e.result ?? (e.started ? "Resume" : "Lobby")} →</strong>
            </button>
          ))}
        </section>
      )}
    </main>
  );
}

function Match({ player, code, open, home }: Props & { code: string }) {
  const ctx = useGame((s) => s.ctx)!;
  const [view, setView] = useState<DuelView>();
  const [run, setRun] = useState<DeckRunState | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  const previous = useRef<DuelView["rival"]>(null);
  const queue = useRef<DeckRunAction[]>([]);
  const command = useRef<Record<string, unknown> | null>(null);
  const wake = useRef(() => {});
  const sound = useGame((s) => s.save.settings.sound);
  useRunSounds(run, sound);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (!pending) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [pending]);

  // One request at a time. Keep unacknowledged moves across transient network failures.
  useEffect(() => {
    let stopped = false,
      sending = false,
      sequence = 0;
    let timer: number;
    // A dropped reply may have already committed. Retry the exact same prefix so
    // its acknowledgement never consumes moves made while we were offline.
    let inFlight: DeckRunAction[] = [];
    function schedule(delay: number) {
      window.clearTimeout(timer);
      timer = window.setTimeout(sync, delay);
    }
    wake.current = () => {
      if (!sending) schedule(150);
    };
    async function sync() {
      if (stopped || sending) return;
      sending = true;
      const localSequence = sequence;
      if (!inFlight.length) inFlight = queue.current.slice(0, 100);
      const actions = inFlight;
      const task = actions.length ? { op: "move", sequence, actions } : (command.current ?? { op: "poll" });
      try {
        const data = await request(player, { code, ...task });
        if (stopped) return;
        if (task.op === "rematch") {
          open(data.code);
          return;
        }
        if (task === command.current) {
          command.current = null;
          setBusy(false);
        }
        if (data.version !== RULES_VERSION + "/" + ctx.dict.version && !data.result) {
          setError("Rules have changed. Reload or start a new duel.");
          return;
        }
        if (data.result || data.sequence !== sequence + actions.length) queue.current = [];
        else queue.current.splice(0, actions.length);
        inFlight = [];
        sequence = data.sequence;
        setPending(!!queue.current.length);
        const before = previous.current?.progress,
          after = data.rival?.progress;
        if (before && after) {
          if (before.phase !== after.phase && after.phase === "lost") setNotice("Opponent eliminated");
          else if (before.phase !== after.phase && after.phase === "won") setNotice("Opponent completed the run");
          else if (before.phase === "level" && after.phase === "cleared")
            setNotice("Opponent cleared the " + after.kind + " level");
          else if (after.total > before.total) setNotice("Opponent scored +" + (after.total - before.total));
        }
        previous.current = data.rival;
        setView(data);
        const next = queue.current.reduce<DeckRunState | null>(
          (state, a) => state && deckRunReducer(state, a, ctx),
          data.run,
        );
        setRun((r) => (task.op === "poll" && r && !data.result && data.sequence === localSequence ? r : next));
        setError("");
        if (command.current || queue.current.length) schedule(120);
        else if (!data.result) schedule(data.countdown ? Math.min(data.countdown, 500) : data.started ? 2200 : 1100);
      } catch (e) {
        if (stopped) return;
        setBusy(false);
        if (task === command.current) command.current = null;
        const retry = !(e instanceof ApiError) || e.status >= 500 || e.status === 429;
        setError(retry ? "Reconnecting… Keep this tab open." : message(e));
        if (retry || task.op === "ready" || task.op === "forfeit") schedule(retry ? 3000 : 250);
      } finally {
        sending = false;
      }
    }
    void sync();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [player, code, ctx]);

  function send(op: string) {
    command.current = { op, ready: !view?.ready };
    setBusy(true);
    wake.current();
  }
  function actDeck(action: DeckRunAction) {
    if (!run || busy || queue.current.length >= 100) return;
    queue.current.push(action);
    setPending(true);
    setRun((r) => r && deckRunReducer(r, action, ctx));
    wake.current();
  }
  function leave() {
    if (!pending || confirm("Leave before the last moves have synced? Unsaved moves may be lost.")) home();
  }
  const rival = view?.rival;
  const progress = rival?.progress;
  const watching = !!rival?.run && !view?.result;
  const shown = watching ? rival.run : run;
  const invite = location.origin + location.pathname + "?duel=" + code;
  return (
    <>
      <div className={column}>
        <header className="flex items-center justify-between text-sm">
          <button
            onClick={() => {
              if (!pending) open("");
            }}
            disabled={pending}
          >
            ← Duels
          </button>
          <strong>Classic Duel · {code}</strong>
          {rival && !view?.result && !watching ? (
            <button
              disabled={busy}
              className="text-bad"
              onClick={() => {
                if (confirm("Forfeit this duel? Your opponent wins.")) send("forfeit");
              }}
            >
              Forfeit
            </button>
          ) : (
            <button onClick={leave}>Home</button>
          )}
        </header>
        {error && (
          <p role="alert" className="text-bad">
            {error}
          </p>
        )}
        {!view && !error && <p>Connecting…</p>}
        {view && !view.result && !run && (
          <section className={panel}>
            <h1 className="text-xl font-bold">
              {getStarterDeck(view.deck).name} · {rival ? "Room full" : "Invite a friend"}
            </h1>
            {!rival && (
              <>
                <input
                  readOnly
                  value={invite}
                  aria-label="Invitation link"
                  onFocus={(e) => e.target.select()}
                  className={field}
                />
                <ActionButton
                  onClick={() =>
                    void navigator.clipboard
                      .writeText(invite)
                      .then(() => setCopied(true))
                      .catch(() => setError("Select the link to copy it."))
                  }
                >
                  {copied ? "Copied!" : "Copy invite link"}
                </ActionButton>
              </>
            )}
            <p>
              {player.name} · {view.ready ? "Ready" : "Waiting"}
            </p>
            <p>
              {view.opponent ?? "Open seat"} ·{" "}
              {rival && !rival.connected ? "Disconnected" : rival?.ready ? "Ready" : "Waiting"}
            </p>
            {view.countdown !== null ? (
              <strong className="text-center text-3xl">Starting in {Math.ceil(view.countdown / 1000)}…</strong>
            ) : (
              <ActionButton disabled={busy || !rival} primary onClick={() => send("ready")}>
                {view.ready ? "Cancel ready" : "Ready up"}
              </ActionButton>
            )}
          </section>
        )}
        {view?.result ? (
          <>
            <Results view={view} />
            <ActionButton primary disabled={busy} onClick={() => send("rematch")}>
              Rematch · Fresh seed
            </ActionButton>
          </>
        ) : (
          progress && (
            <section className="rounded-xl border border-tile-border bg-surface px-4 py-2 text-sm tabular-nums">
              <div className="flex justify-between">
                <strong>
                  {watching ? "Watching " : ""}
                  {view?.opponent}
                </strong>
                <span>
                  {["won", "lost"].includes(progress.phase)
                    ? "Finished"
                    : !rival.connected
                      ? "Disconnected"
                      : progress.phase === "shop"
                        ? "Shopping"
                        : progress.phase === "cleared"
                          ? "Cleared"
                          : "Playing"}{" "}
                  · {progress.total} pts
                </span>
              </div>
              <progress className="w-full accent-current" max={progress.target} value={progress.score} />
              <div className="flex flex-wrap justify-between text-xs text-muted">
                <span>
                  R{progress.round} · {progress.kind} · {progress.score}/{progress.target}
                </span>
                <span>
                  {progress.plays} plays · {progress.discards} discards
                </span>
              </div>
              {watching && run && (
                <p className="mt-2">
                  Your run ended · {summarizeDeckRun(run).levelsCleared} cleared · {summarizeDeckRun(run).totalScore}{" "}
                  pts
                </p>
              )}
              <div aria-live="polite" className="text-xs text-good">
                {notice}
              </div>
            </section>
          )
        )}
      </div>
      {shown && !view?.result && (
        <div inert={watching}>
          <DeckRunScreen
            key={watching ? "rival" : "me"}
            run={shown}
            duel={{ actDeck: watching ? () => {} : actDeck, goHome: leave, watching }}
          />
        </div>
      )}
    </>
  );
}

function Results({ view }: { view: DuelView }) {
  const a = view.run,
    b = view.rival?.run;
  const runs = a && b ? [a, b] : [];
  return (
    <section className={panel + " mb-1"}>
      <h1 className="text-center text-3xl font-bold">{view.result}</h1>
      {view.forfeited && <p className="text-center">By forfeit</p>}
      {runs.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-3 text-center">
            {runs.map((r, i) => {
              const s = summarizeDeckRun(r);
              return (
                <div key={i} className="rounded-xl bg-surface-2 p-3 text-sm">
                  <b>{i ? view.opponent : "You"}</b>
                  <p className="my-2 text-2xl font-bold">{s.totalScore} pts</p>
                  <p>{s.levelsCleared} levels cleared</p>
                  <p>{s.wordsFound} words</p>
                  <p>
                    {r.deck.length} tiles · ◎ {s.currencyEarned}
                  </p>
                  <p className="mt-2 break-words font-bold">
                    {s.bestWord ? s.bestWord.word + " · " + s.bestWord.score : "No words"}
                  </p>
                  <p className="text-xs text-muted">{r.relics.map((id) => relicName(id)).join(" · ")}</p>
                  <details className="mt-2">
                    <summary>Final deck</summary>
                    {r.deck.map((t) => t.text).join(" · ")}
                  </details>
                </div>
              );
            })}
          </div>
          <table className="text-center text-sm tabular-nums">
            <caption className="mb-2 font-bold">Points by level</caption>
            <tbody>
              {Array.from({ length: Math.max(...runs.map((r) => r.history.length)) }, (_, i) => (
                <tr key={i}>
                  <td>{runs[0]!.history[i]?.score ?? "–"}</td>
                  <th>{i + 1}</th>
                  <td>{runs[1]!.history[i]?.score ?? "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
