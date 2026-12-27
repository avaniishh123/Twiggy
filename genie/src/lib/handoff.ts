import type { ChatInput } from "./types";

/**
 * Carries a request from another page to the chat. It is not in the address, because then a link
 * from anywhere could make Genie act for whoever opens it.
 */
const KEY = "twiggy-handoff";
export const leaveForGenie = (input: ChatInput["input"]) => sessionStorage.setItem(KEY, JSON.stringify(input));
export function takeHandoff(): ChatInput["input"] | null {
  const saved = sessionStorage.getItem(KEY);
  sessionStorage.removeItem(KEY);
  try {
    return saved ? (JSON.parse(saved) as ChatInput["input"]) : null;
  } catch {
    return null;
  }
}

/** Only a path on this site. Anything else goes home. */
export const safeNext = (next: string | null | undefined) => (next && /^\/(?![/\\])[^\s\\]*$/.test(next) ? next : "/");
