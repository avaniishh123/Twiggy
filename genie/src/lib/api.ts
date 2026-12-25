import type { ChatEvent, ChatInput } from "./types";

export class ApiError extends Error {
  constructor(readonly code: string, message: string, readonly status: number) {
    super(message);
  }
}

async function check(response: Response): Promise<Response> {
  if (response.ok) return response;
  const body = (await response.json().catch(() => null)) as { error?: { code: string; message: string } } | null;
  if (response.status === 401 && !location.pathname.startsWith("/login")) location.assign("/login");
  throw new ApiError(body?.error?.code ?? "UNKNOWN", body?.error?.message ?? "Something went wrong. Please try again.", response.status);
}

const send = (path: string, method: string, body?: unknown, signal?: AbortSignal) =>
  fetch(path, {
    method, signal,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch((error: unknown) => {
    if (signal?.aborted) throw error;
    throw new ApiError("OFFLINE", "Can't reach Genie. Check your connection and try again.", 0);
  }).then(check);

export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await send(path, method, body);
  return (response.status === 204 ? undefined : await response.json()) as T;
}

/** Sends one message and yields the server's events as they arrive. */
export async function* chat(input: ChatInput, signal: AbortSignal): AsyncGenerator<ChatEvent> {
  const response = await send("/api/chat", "POST", input, signal);
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    buffer += value;
    const blocks = buffer.split("\n\n");
    buffer = blocks.pop() ?? "";
    for (const block of blocks) {
      const data = block.split("\n").find((l) => l.startsWith("data: "));
      if (data) yield JSON.parse(data.slice(6)) as ChatEvent;
    }
  }
}
