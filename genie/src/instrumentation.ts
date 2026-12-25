import type { Instrumentation } from "next";

/** Unhandled server errors as one JSON line each, for any log collector. */
export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  const kind = error instanceof Error ? error.name : "unknown";
  console.error(JSON.stringify({
    time: new Date().toISOString(), level: "error", event: "unhandled", kind,
    path: request.path.split("?")[0], route: context.routePath,
  }));
};
