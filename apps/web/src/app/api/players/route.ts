import { createPlayer } from "@/server/daily";
import { clientIp, getDeps, rateLimited, readJson, respond, tooMany } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Creates an anonymous player with a display name; the response holds the secret token. */
export async function POST(req: Request) {
  if (rateLimited(`players:${clientIp(req)}`, 10, 60 * 60 * 1000)) return tooMany();
  const deps = await getDeps();
  return respond(await createPlayer(deps, await readJson(req)));
}
