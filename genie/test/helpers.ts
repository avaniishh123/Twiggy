import pg from "pg";
import { afterAll, expect, inject } from "vitest";
import type { Part } from "../src/lib/types";
import { GenieUser, type Turn } from "../testing/client";
import type { TestProfile } from "../testing/data";
import type { Script, Step } from "../testing/fake-gemini";

export const urls = inject("urls");
export const db = new pg.Pool({ connectionString: inject("databaseUrl"), max: 2 });
afterAll(() => db.end());

export const newUser = (profile: Partial<TestProfile> = {}, genieUrl = urls.genieUrl) => GenieUser.create({ ...urls, genieUrl }, profile);

let n = 0;
/** Says something unique, so that parallel tests never share a script. */
export const phrase = (text: string) => `${text} (${process.pid}-${++n})`;

export async function script(when: string, steps: Step[], faults: Script["faults"] = []): Promise<void> {
  await fetch(`${urls.fakeUrl}/scripts`, { method: "POST", body: JSON.stringify({ when, steps, faults }) });
}
export async function seen(when: string) {
  const r = await fetch(`${urls.fakeUrl}/seen?when=${encodeURIComponent(when)}`);
  return (await r.json()) as { body: { contents: { role: string; parts: { text?: string; [k: string]: unknown }[] }[]; tools: { functionDeclarations: { name: string }[] }[]; [k: string]: unknown }; headers: Record<string, string> }[];
}
/** The user types this, and the model answers with these steps. */
export async function chat(user: GenieUser, text: string, steps: Step[], faults?: Script["faults"]): Promise<Turn> {
  await script(text, steps, faults);
  return user.say(text);
}

export const part = <T extends Part["type"]>(turn: Turn, type: T) =>
  turn.parts.find((p): p is Extract<Part, { type: T }> => p.type === type);
export const add = (dish_id: string, quantity = 1, mode = "set") => ({ name: "add_to_cart", input: { dish_id, quantity, mode } });

/** Fills the cart and gets a preview, which is where every confirmation test begins. */
export async function previewed(user: GenieUser, dishId: string, quantity = 1): Promise<Turn> {
  const turn = await chat(user, phrase("order this"), [{ tools: [add(dishId, quantity)] }, { tools: [{ name: "preview_order" }] }, { text: "Shall I order it?" }]);
  expect(part(turn, "preview"), JSON.stringify(turn.parts)).toBeDefined();
  expect(user.pending?.stage).toBe("preview");
  return turn;
}
