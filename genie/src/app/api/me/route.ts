import { z } from "zod";
import { CITIES, type Profile } from "@/lib/types";
import { commerce, getProfile } from "@/server/commerce";
import { readBody, requireToken, route } from "@/server/session";

export const GET = route(async () => Response.json(await getProfile(await requireToken())));

const Body = z.strictObject({
  name: z.string().trim().min(1, "Enter your name.").max(100),
  address: z.string().trim().max(300).transform((v) => v || null),
  city: z.enum(CITIES, "Choose a city."),
});

export const PATCH = route(async (request) => {
  const token = await requireToken();
  const body = await readBody(request, Body);
  // Coordinates belong to the old address. Without them, delivery times start at the city centre.
  return Response.json(await commerce<Profile>(token, "PATCH", "/api/me", { ...body, lat: null, lng: null }));
});
