import { getDeps, playerFrom, rateLimited, readJson, respond, tooMany, unauthorized } from "@/server/http";
import { DuelError } from "@/server/duel";
import { duelRequest } from "@/server/duelStore";

export async function POST(req: Request) {
  const deps = await getDeps();
  const player = await playerFrom(req, deps);
  if (!player) return unauthorized();
  const body = await readJson(req);
  if (!body || typeof body !== "object" || !("op" in body))
    return respond({ status: 400, body: { error: "Missing operation." } });
  if (
    rateLimited("duel:" + player.id, 420, 60000) ||
    (["create", "join", "rematch"].includes(String(body.op)) && rateLimited("rooms:" + player.id, 20, 60000))
  )
    return tooMany();
  try {
    return respond({ status: 200, body: await duelRequest(player, body, deps.words) });
  } catch (e) {
    if (e instanceof DuelError) return respond({ status: 400, body: { error: e.message } });
    throw e;
  }
}
