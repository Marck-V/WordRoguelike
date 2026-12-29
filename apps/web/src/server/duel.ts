import { randomBytes } from "node:crypto";
import {
  createDeckRun,
  DAILY_CONFIG,
  dailyStarterDeck,
  deckLevelKind,
  deckRunReducer,
  isDeckRunAction,
  RULES_VERSION,
  STARTER_DECKS,
  LEVEL_KINDS,
  summarizeDeckRun,
  type DeckRunState,
  type StarterDeckId,
} from "@wr/engine";
import type { ServerWords } from "./words";
import type { Player } from "./store";

type Seat = {
  id: string;
  name: string;
  ready: boolean;
  seen: number;
  sequence: number;
  run: DeckRunState | null;
};
export type Room = {
  code: string;
  seed: string;
  deck: StarterDeckId;
  version: string;
  seats: Seat[];
  start: number | null;
  forfeit: string | null;
  previous: string | null;
};
type Identity = Pick<Player, "id" | "name">;
const seat = ({ id, name }: Identity, seen: number): Seat => ({ id, name, seen, ready: false, sequence: 0, run: null });
export const version = (words: ServerWords) => RULES_VERSION + "/" + words.dictVersion;
export class DuelError extends Error {}

export function makeRoom(player: Identity, deck: unknown, words: ServerWords, now: number, previous?: Room): Room {
  const seed = randomBytes(16).toString("hex");
  const starter = deck === "random" ? dailyStarterDeck(seed) : STARTER_DECKS.find((d) => d.id === deck)?.id;
  if (!starter) throw new DuelError("Choose a starter deck.");
  return {
    code: randomBytes(4).toString("hex").toUpperCase(),
    seed,
    deck: starter,
    version: version(words),
    seats: previous ? previous.seats.map((p) => seat(p, p.id === player.id ? now : 0)) : [seat(player, now)],
    start: null,
    forfeit: null,
    previous: previous?.code ?? null,
  };
}

const finished = (s: Seat) => s.run?.phase === "lost" || s.run?.phase === "won";
export function compareProgress(a: { levelsCleared: number; totalScore: number }, b: typeof a) {
  return a.levelsCleared - b.levelsCleared || a.totalScore - b.totalScore;
}

export function outcome(room: Room, id: string) {
  if (room.forfeit) return room.forfeit === id ? "Defeat" : "Victory";
  if (room.seats.length !== 2 || !room.seats.every(finished)) return null;
  const [a, b] = room.seats.map((s) => summarizeDeckRun(s.run!));
  const diff = compareProgress(a!, b!) * (room.seats[0]!.id === id ? 1 : -1);
  return diff === 0 ? "Draw" : diff > 0 ? "Victory" : "Defeat";
}

export function member(room: Room, id: string) {
  const self = room.seats.find((s) => s.id === id);
  if (!self) throw new DuelError("This room is private or full.");
  return self;
}

// Modify only a private snapshot. The repository commits it if its revision still matches.
export function advance(room: Room, player: Identity, body: Record<string, unknown>, words: ServerWords, now: number) {
  const { op } = body;
  if (op === "join" && room.seats.length === 1 && room.seats[0]!.id !== player.id) {
    room.seats.push(seat(player, now));
    return true;
  }
  const me = member(room, player.id);
  if (outcome(room, me.id)) return false;
  const heartbeat = now - me.seen >= 8000;
  if (!room.start && now - me.seen >= 20000) me.ready = false;
  if (heartbeat) me.seen = now;
  if (op === "poll" || op === "join") return heartbeat;
  if (op === "forfeit" && room.seats.length === 2 && !finished(me)) {
    room.forfeit = me.id;
    return true;
  }
  if (room.version !== version(words)) throw new DuelError("Game rules changed. Start a new duel.");
  if (op === "ready" && !room.start) {
    me.ready = body.ready === true;
    me.seen = now;
    for (const s of room.seats) if (now - s.seen >= 20000) s.ready = false;
    if (room.seats.length === 2 && room.seats.every((s) => s.ready)) {
      room.start = now + 4000;
      for (const s of room.seats) s.run = createDeckRun(words.ctx, room.seed, room.deck, DAILY_CONFIG);
    }
    return true;
  }
  if (op === "move" && me.run && room.start && now >= room.start) {
    if (body.sequence !== me.sequence || finished(me)) return heartbeat;
    if (!Array.isArray(body.actions) || !body.actions.length || body.actions.length > 100)
      throw new DuelError("Invalid move batch.");
    for (const action of body.actions) {
      if (!isDeckRunAction(action) || (action.type === "level" && action.action.type === "timeout"))
        throw new DuelError("Invalid move.");
      me.run = deckRunReducer(me.run, action, words.ctx);
      if (me.run.phase === "cleared" && me.run.history.length === me.run.config.rounds * LEVEL_KINDS.length)
        me.run = deckRunReducer(me.run, { type: "continue" }, words.ctx);
      me.sequence++;
    }
    me.seen = now;
    return true;
  }
  throw new DuelError("Room changed. Refresh and try again.");
}

export function overview(room: Room, id: string) {
  return {
    code: room.code,
    deck: room.deck,
    opponent: room.seats.find((s) => s.id !== id)?.name,
    result: outcome(room, id),
    started: !!room.start,
  };
}
export function project(room: Room, id: string, now: number) {
  const me = member(room, id);
  const other = room.seats.find((s) => s !== me);
  const live = room.start !== null && now >= room.start;
  const run = live ? other?.run : null;
  const result = outcome(room, id);
  return {
    ...overview(room, id),
    version: room.version,
    ready: me.ready,
    sequence: me.sequence,
    countdown: room.start === null ? null : Math.max(0, room.start - now),
    run: live ? me.run : null,
    rival: other
      ? {
          ready: other.ready,
          connected: now - other.seen < 20000,
          run: finished(me) || result ? run : null,
          progress: run
            ? {
                round: run.round + 1,
                kind: deckLevelKind(run),
                phase: run.phase,
                total: summarizeDeckRun(run).totalScore,
                score: run.level.score,
                target: run.level.targetScore,
                plays: run.level.playsLeft,
                discards: run.level.discardsLeft,
              }
            : null,
        }
      : null,
    forfeited: !!room.forfeit,
  };
}
export type DuelView = ReturnType<typeof project>;
export type DuelEntry = ReturnType<typeof overview>;
