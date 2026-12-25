import { z } from "zod";
import { commerce } from "@/server/commerce";
import { readBody, route, startSession } from "@/server/session";

const Body = z.strictObject({ email: z.string().max(254), password: z.string().max(128) });

export const POST = route(async (request) => {
  const body = await readBody(request, Body);
  const { access_token } = await commerce<{ access_token: string }>(null, "POST", "/api/auth/login", body);
  await startSession(access_token);
  return Response.json({ ok: true });
});
