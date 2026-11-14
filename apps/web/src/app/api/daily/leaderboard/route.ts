import { leaderboard } from "@/server/daily";
import { getDeps, playerFrom, respond } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const deps = await getDeps();
  const date = new URL(req.url).searchParams.get("date");
  return respond(await leaderboard(deps, await playerFrom(req, deps), date));
}
