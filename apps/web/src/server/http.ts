// Glue between Next.js route handlers and the daily logic.
import { NextResponse } from "next/server";
import type { ApiResult, Deps } from "./daily";
import { authenticate } from "./auth";
import { getStore, type Player } from "./store";
import { loadWords } from "./words";

/** Big enough for any honest run's action log. */
const MAX_BODY_BYTES = 1_000_000;

export async function getDeps(): Promise<Deps> {
  const secret = process.env.DAILY_SEED_SECRET ?? (process.env.NODE_ENV === "production" ? null : "dev-only-secret");
  if (!secret) throw new Error("DAILY_SEED_SECRET is not set");
  return { store: getStore(), words: await loadWords(), secret, now: () => Date.now() };
}

export const respond = ({ status, body }: ApiResult) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export const unauthorized = () => respond({ status: 401, body: { error: "unauthorized" } });

/** The request's JSON body, or undefined when it's missing, malformed or too large. */
export async function readJson(req: Request): Promise<unknown> {
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export const playerFrom = (req: Request, deps: Deps): Promise<Player | null> =>
  authenticate(req.headers.get("authorization"), deps.store);

const hits = new Map<string, number[]>();

/**
 * True when `key` made more than `limit` requests in the last `windowMs`.
 * Per server instance only, which is enough to blunt a script hammering one endpoint.
 */
export function rateLimited(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 10_000) hits.clear();
  return recent.length > limit;
}

export const clientIp = (req: Request) => req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";

export const tooMany = () => respond({ status: 429, body: { error: "rate-limited" } });
