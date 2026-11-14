import { startDaily } from "@/server/daily";
import { getDeps, playerFrom, rateLimited, respond, tooMany, unauthorized } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const deps = await getDeps();
  const player = await playerFrom(req, deps);
  if (!player) return unauthorized();
  if (rateLimited(`start:${player.id}`, 30, 60 * 1000)) return tooMany();
  return respond(await startDaily(deps, player));
}
