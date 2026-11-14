import { renamePlayer } from "@/server/daily";
import { getDeps, playerFrom, rateLimited, readJson, respond, tooMany, unauthorized } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const deps = await getDeps();
  const player = await playerFrom(req, deps);
  return player ? respond({ status: 200, body: { id: player.id, name: player.name } }) : unauthorized();
}

export async function PATCH(req: Request) {
  const deps = await getDeps();
  const player = await playerFrom(req, deps);
  if (!player) return unauthorized();
  if (rateLimited(`rename:${player.id}`, 10, 60 * 60 * 1000)) return tooMany();
  return respond(await renamePlayer(deps, player, await readJson(req)));
}
