import type { ConversationSummary } from "@/lib/types";
import { commerce } from "@/server/commerce";
import { requireToken, route } from "@/server/session";

export const GET = route(async () => {
  const page = await commerce<{ items: ConversationSummary[] }>(await requireToken(), "GET", "/api/conversations?page_size=50");
  return Response.json({ items: page.items.map(({ id, title, updated_at }) => ({ id, title, updated_at })) });
});
