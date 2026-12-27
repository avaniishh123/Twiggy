import { getCities } from "@/server/commerce";
import { route } from "@/server/session";

export const dynamic = "force-dynamic";
export const GET = route(async () =>
  Response.json(await getCities(), { headers: { "cache-control": "public, max-age=3600" } }));
