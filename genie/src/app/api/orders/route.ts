import { getOrders } from "@/server/commerce";
import { requireToken, route } from "@/server/session";

export const GET = route(async () => Response.json({ items: await getOrders(await requireToken(), 20) }));
