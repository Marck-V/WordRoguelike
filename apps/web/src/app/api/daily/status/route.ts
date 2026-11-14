import { dailyStatus } from "@/server/daily";
import { getDeps, playerFrom, respond } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const deps = await getDeps();
  return respond(await dailyStatus(deps, await playerFrom(req, deps)));
}
