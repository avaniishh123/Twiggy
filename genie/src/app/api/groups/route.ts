import { z } from "zod";
import { startGroup } from "@/server/commerce";
import { readBody, requireToken, route } from "@/server/session";

const Body = z.strictObject({ restaurant_id: z.string().regex(/^R\d{3}$/) });

export const POST = route(async (request) => {
  const token = await requireToken();
  return Response.json(await startGroup(token, (await readBody(request, Body)).restaurant_id), { status: 201 });
});
