import { z } from "zod";
import { getCities } from "@/server/commerce";
import { GenieError } from "@/server/errors";
import { readBody, route } from "@/server/session";
import { Answer, keepWeather } from "@/server/weather";

const Body = Answer.extend({ city: z.string().max(60) });

/** What the visitor's own browser heard from the weather service. */
export const POST = route(async (request) => {
  const { city, current } = await readBody(request, Body);
  if (!(await getCities()).some((c) => c.name === city)) throw new GenieError("INVALID_REQUEST", "This city is not known.", 400);
  await keepWeather(city, { current });
  return new Response(null, { status: 204 });
});
