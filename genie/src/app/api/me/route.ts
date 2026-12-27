import { z } from "zod";
import { getCities, getProfile, saveProfile } from "@/server/commerce";
import { GenieError } from "@/server/errors";
import { readBody, requireToken, route } from "@/server/session";

export const GET = route(async () => Response.json(await getProfile(await requireToken())));

const Body = z.strictObject({
  name: z.string().trim().min(1, "Enter your name.").max(100).optional(),
  address: z.string().trim().max(300).transform((v) => v || null),
  city: z.string().max(60),
});

export const PATCH = route(async (request) => {
  const token = await requireToken();
  const body = await readBody(request, Body);
  if (!(await getCities()).some((c) => c.name === body.city)) throw new GenieError("INVALID_REQUEST", "Choose a city from the list.", 400);
  return Response.json(await saveProfile(token, body));
});
