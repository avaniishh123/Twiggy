import { getOrder } from "@/server/commerce";
import { requireToken, route } from "@/server/session";

export const GET = route<{ params: Promise<{ id: string }> }>(async (_request, { params }) =>
  Response.json(await getOrder(await requireToken(), (await params).id)));
