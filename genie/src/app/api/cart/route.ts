import { z } from "zod";
import { Cart } from "@/lib/types";
import { clearPending, tryLock, unlock } from "@/server/agent/pending";
import { getCart, getProfile } from "@/server/commerce";
import { GenieError } from "@/server/errors";
import { TwiggyMcp } from "@/server/mcp";
import { readBody, requireToken, route } from "@/server/session";

export const GET = route(async () => Response.json(await getCart(await requireToken())));

const Body = z.strictObject({
  dish_id: z.string().regex(/^D\d{4}$/),
  quantity: z.number().int().min(0).max(20),
  mode: z.enum(["add", "set", "replace_cart"]),
});

/** The buttons use the same MCP tool as the agent, so both follow the same rules. */
export const POST = route(async (request) => {
  const token = await requireToken();
  const change = await readBody(request, Body);
  const { id: userId } = await getProfile(token);
  if (!tryLock(userId)) throw new GenieError("GENIE_BUSY", "Genie is still working on your cart. Try again in a moment.");
  let mcp: TwiggyMcp | undefined;
  try {
    mcp = await TwiggyMcp.open(token);
    const result = await mcp.call("add_to_cart", change);
    if (!result.ok) throw new GenieError(result.error.code, result.error.message);
    clearPending(userId); // what the user saw in the preview is no longer what is in the cart
    return Response.json(Cart.parse(result.data));
  } finally {
    unlock(userId);
    await mcp?.close();
  }
});
