import { z } from "zod";
import { ALLERGENS, DIETS } from "@/lib/types";
import { commerce, getProfile } from "@/server/commerce";
import { readBody, requireToken, route } from "@/server/session";

const Body = z.strictObject({
  diet: z.enum(DIETS, "Choose what you eat."),
  allergens: z.array(z.enum(ALLERGENS)),
  default_budget: z.number().positive("The budget must be above zero.").max(100_000).nullable(),
});

export const PUT = route(async (request) => {
  const token = await requireToken();
  await commerce(token, "PUT", "/api/me/diet-preferences", await readBody(request, Body));
  return Response.json(await getProfile(token));
});
