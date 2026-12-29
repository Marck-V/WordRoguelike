import { neon } from "@neondatabase/serverless";
import { advance, DuelError, makeRoom, member, outcome, overview, project, type Room } from "./duel";
import type { ServerWords } from "./words";
import type { Player } from "./store";

type Row = { state: Room; revision: number };
const globalRooms = globalThis as typeof globalThis & { duelRooms?: Map<string, Row> };
const memory = (globalRooms.duelRooms ??= new Map<string, Row>());

export async function duelRequest(player: Player, body: Record<string, unknown>, words: ServerWords) {
  const sql = process.env.NODE_ENV !== "test" && process.env.DATABASE_URL ? neon(process.env.DATABASE_URL) : null;
  const { id } = player;
  const { code, op } = body;
  if (op === "list") {
    const rows = sql
      ? await sql`select summary from duels where host = ${id} or guest = ${id}
      order by created_at desc limit 50`
      : [...memory.values()]
          .reverse()
          .filter((r) => r.state.seats.some((s) => s.id === id))
          .slice(0, 50)
          .map((r) => ({ summary: summary(r.state) }));
    return rows.map((r) => r.summary[id]);
  }
  for (let attempt = 0; attempt < 8; attempt++) {
    let row: Row | undefined;
    if (op !== "create") {
      if (typeof code !== "string" || !/^[A-F0-9]{8}$/.test(code))
        throw new DuelError("Enter an eight-character code.");
      row = sql
        ? ((await sql`select state,revision from duels where code=${code}`)[0] as Row | undefined)
        : structuredClone(memory.get(code));
      if (!row) throw new DuelError("Room not found.");
    }
    const now = Date.now();
    if (!row || op === "rematch") {
      if (row) {
        member(row.state, id);
        if (!outcome(row.state, id)) throw new DuelError("Finish the duel first.");
      }
      const room = makeRoom(player, row ? row.state.deck : body.deck, words, now, row?.state);
      if (sql) {
        const inserted = await sql`insert into duels(code,host,guest,previous,state,summary)
          values (${room.code},${room.seats[0]!.id},${room.seats[1]?.id ?? null},${room.previous},
          ${JSON.stringify(room)}::jsonb,${JSON.stringify(summary(room))}::jsonb)
          on conflict do nothing returning code`;
        if (!inserted.length) {
          const existing = (await sql`select state from duels where previous=${room.previous}`)[0];
          if (existing) return project(existing.state, id, now);
          continue;
        }
      } else {
        if (room.previous) {
          const existing = [...memory.values()].find((r) => r.state.previous === room.previous);
          if (existing) return project(existing.state, id, now);
        }
        if (memory.has(room.code)) continue;
        memory.set(room.code, { state: room, revision: 0 });
      }
      return project(room, id, now);
    }
    const { state, revision } = row;
    if (advance(state, player, body, words, now)) {
      // Simultaneous actions by both players must survive. Re-read and retry on conflict.
      if (sql) {
        const saved = await sql`update duels set state=${JSON.stringify(state)}::jsonb,
          guest=${state.seats[1]?.id ?? null}, summary=${JSON.stringify(summary(state))}::jsonb,
          revision=revision+1 where code=${state.code} and revision=${revision} returning code`;
        if (!saved.length) continue;
      } else memory.set(state.code, { state, revision: revision + 1 });
    }
    return project(state, id, Date.now());
  }
  throw new DuelError("Room busy. Try again.");
}

function summary(room: Room) {
  return Object.fromEntries(room.seats.map((s) => [s.id, overview(room, s.id)]));
}
