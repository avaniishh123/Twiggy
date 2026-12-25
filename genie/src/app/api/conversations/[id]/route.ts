import { getPending, viewOf } from "@/server/agent/pending";
import { commerce, getConversation, getProfile } from "@/server/commerce";
import { requireToken, route } from "@/server/session";

type Context = { params: Promise<{ id: string }> };

export const GET = route<Context>(async (_request, { params }) => {
  const token = await requireToken();
  const [conversation, profile] = await Promise.all([getConversation(token, (await params).id), getProfile(token)]);
  // The transcript stays on the server: it holds the raw tool results and the model's own data.
  return Response.json({
    id: conversation.id,
    title: conversation.title,
    messages: conversation.messages,
    pending: viewOf(getPending(profile.id, conversation.id)),
  });
});

export const DELETE = route<Context>(async (_request, { params }) => {
  await commerce(await requireToken(), "DELETE", `/api/conversations/${encodeURIComponent((await params).id)}`);
  return new Response(null, { status: 204 });
});
