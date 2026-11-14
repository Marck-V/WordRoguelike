// Anonymous players: a random id plus a secret token the browser keeps. Only
// a hash of the token is stored, so a database leak can't be used to post as anyone.
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { LeaderboardStore, Player } from "./store";

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export function newCredentials(): { id: string; token: string; tokenHash: string } {
  const token = randomBytes(32).toString("base64url");
  return { id: randomUUID(), token, tokenHash: hashToken(token) };
}

/** The player behind an `Authorization: Bearer <id>.<token>` header, or null. */
export async function authenticate(header: string | null, store: LeaderboardStore): Promise<Player | null> {
  const match = /^Bearer ([0-9a-f-]{36})\.([A-Za-z0-9_-]{20,100})$/.exec(header ?? "");
  if (!match) return null;
  const player = await store.getPlayer(match[1]!);
  if (!player) return null;
  const given = Buffer.from(hashToken(match[2]!), "hex");
  const stored = Buffer.from(player.tokenHash, "hex");
  return given.length === stored.length && timingSafeEqual(given, stored) ? player : null;
}
