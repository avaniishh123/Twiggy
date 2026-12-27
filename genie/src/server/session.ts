import "server-only";
import { cookies, headers } from "next/headers";
import { z } from "zod";
import { GenieError, signInAgain } from "./errors";
import { log } from "./log";

const COOKIE = "genie_session";

/** The Commerce API's own token, in a cookie that page scripts cannot read. */
export async function startSession(token: string): Promise<void> {
  const h = await headers();
  const claims = z.object({ exp: z.number() }).parse(JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString()));
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "strict",
    secure: h.get("x-forwarded-proto") === "https",
    path: "/",
    expires: new Date(claims.exp * 1000),
  });
}

export const endSession = async () => void (await cookies()).delete(COOKIE);

/** From the cookie, or from an Authorization header for scripts such as the evaluation. */
export async function readToken(): Promise<string | null> {
  const bearer = /^Bearer ([^\s]+)$/i.exec((await headers()).get("authorization") ?? "")?.[1];
  return bearer ?? (await cookies()).get(COOKIE)?.value ?? null;
}

export async function requireToken(): Promise<string> {
  const token = await readToken();
  if (!token) throw signInAgain();
  return token;
}

/** Wraps every API route: refuses calls from other web sites and gives all errors one shape. */
export function route<C>(handler: (request: Request, context: C) => Promise<Response>) {
  return async (request: Request, context: C): Promise<Response> => {
    try {
      const site = request.headers.get("sec-fetch-site");
      if (request.method !== "GET" && site && site !== "same-origin" && site !== "none") {
        throw new GenieError("CROSS_SITE_REQUEST", "This request came from another web site.", 403);
      }
      return await handler(request, context);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return failure(new GenieError("INVALID_REQUEST", error.issues[0]?.message ?? "The request is not valid.", 400));
      }
      if (error instanceof GenieError) return failure(error);
      log("error", "route_crashed", { path: new URL(request.url).pathname, kind: error instanceof Error ? error.name : "unknown" });
      return failure(new GenieError("INTERNAL_ERROR", "That didn't work on our side. Please try again in a moment.", 500));
    }
  };
}

const failure = ({ code, message, status, details }: GenieError) =>
  Response.json({ error: { code, message, details } }, { status });

export async function readBody<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  const text = await request.text();
  if (text.length > 20_000) throw new GenieError("REQUEST_TOO_LARGE", "The request is too large.", 413);
  try {
    return schema.parse(JSON.parse(text));
  } catch (error) {
    if (error instanceof SyntaxError) throw new GenieError("INVALID_REQUEST", "The request is not valid JSON.", 400);
    throw error;
  }
}
