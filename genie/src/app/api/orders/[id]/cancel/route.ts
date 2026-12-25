import { commerce, getOrder } from "@/server/commerce";
import { requireToken, route } from "@/server/session";

export const POST = route<{ params: Promise<{ id: string }> }>(async (_request, { params }) => {
  const token = await requireToken();
  const { id } = await params;
  await commerce(token, "POST", `/api/orders/${encodeURIComponent(id)}/cancel`);
  return Response.json(await getOrder(token, id));
});
