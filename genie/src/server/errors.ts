import "server-only";

/** A failure the user may read. `message` is always written by us or by the Commerce API. */
export class GenieError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 409,
    readonly details: unknown = null,
  ) {
    super(message);
  }
}

export const signInAgain = () => new GenieError("UNAUTHENTICATED", "Please sign in again.", 401);
