import { z } from "zod";
import { ALLERGENS, DIETS, SERVED_CITIES } from "@/lib/types";
import { commerce } from "@/server/commerce";
import { getConfig } from "@/server/config";
import { GenieError } from "@/server/errors";
import { readBody, route, startSession } from "@/server/session";

/** For testers: sign in with a token from POST /api/eval/token, or make a test user with a profile. */
const Body = z.union([
  z.strictObject({ token: z.string().regex(/^[\w-]+\.[\w-]+\.[\w-]+$/, "That is not a Twiggy token.").max(2000) }),
  z.strictObject({
    diet: z.enum(DIETS),
    allergens: z.array(z.enum(ALLERGENS)),
    city: z.enum(SERVED_CITIES),
    budget: z.number().positive().optional(),
  }),
]);

export const POST = route(async (request) => {
  if (!getConfig().GENIE_EVAL_LOGIN) throw new GenieError("NOT_FOUND", "Not found", 404);
  const body = await readBody(request, Body);
  const token = "token" in body ? body.token : (await commerce<{ token: string }>(null, "POST", "/api/eval/token", body)).token;
  await commerce(token, "GET", "/api/me"); // 401 for a wrong or expired token
  await startSession(token);
  return Response.json({ ok: true });
});
