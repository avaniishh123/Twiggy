import { z } from "zod";
import { commerce } from "@/server/commerce";
import { readBody, route, startSession } from "@/server/session";

const Body = z.strictObject({
  name: z.string().trim().min(1, "Enter your name.").max(100),
  email: z.email("Enter a valid email address.").max(254),
  password: z.string().min(8, "Use at least 8 characters for the password.").max(128),
});

export const POST = route(async (request) => {
  const body = await readBody(request, Body);
  const { access_token } = await commerce<{ access_token: string }>(null, "POST", "/api/auth/signup", body);
  await startSession(access_token);
  return Response.json({ ok: true }, { status: 201 });
});
