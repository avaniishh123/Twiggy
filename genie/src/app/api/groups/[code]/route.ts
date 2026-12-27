import { z } from "zod";
import { clearPending, tryLock, unlock } from "@/server/agent/pending";
import { closeGroup, getGroup, getProfile, pickForGroup, removeFromGroup, reopenGroup } from "@/server/commerce";
import { GenieError } from "@/server/errors";
import { readBody, requireToken, route } from "@/server/session";

type Context = { params: Promise<{ code: string }> };
const Body = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("pick"), dish_id: z.string().regex(/^D\d{4}$/), quantity: z.number().int().min(0).max(20) }),
  z.strictObject({ action: z.literal("remove"), pick_id: z.number().int().positive() }),
  z.strictObject({ action: z.literal("close"), total: z.number().positive() }),
  z.strictObject({ action: z.literal("reopen") }),
]);

export const GET = route<Context>(async (_request, { params }) => Response.json(await getGroup(await requireToken(), (await params).code)));

export const POST = route<Context>(async (request, { params }) => {
  const token = await requireToken();
  const { code } = await params;
  const change = await readBody(request, Body);
  if (change.action === "pick") return Response.json(await pickForGroup(token, code, change.dish_id, change.quantity));
  if (change.action === "remove") return Response.json(await removeFromGroup(token, code, change.pick_id));
  if (change.action === "reopen") return Response.json(await reopenGroup(token, code));
  // Closing fills the host's cart, so it waits for Genie like every other change to a cart.
  const { id: userId } = await getProfile(token);
  if (!tryLock(userId)) throw new GenieError("GENIE_BUSY", "Genie is still working on your cart. Try again in a moment.");
  try {
    const group = await closeGroup(token, code, change.total);
    clearPending(userId);
    return Response.json(group);
  } finally {
    unlock(userId);
  }
});
