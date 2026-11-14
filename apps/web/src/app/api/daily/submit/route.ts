import { submitDaily } from "@/server/daily";
import { getDeps, playerFrom, rateLimited, readJson, respond, tooMany, unauthorized } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const deps = await getDeps();
  const player = await playerFrom(req, deps);
  if (!player) return unauthorized();
  if (rateLimited(`submit:${player.id}`, 10, 60 * 1000)) return tooMany();
  return respond(await submitDaily(deps, player, await readJson(req)));
}
