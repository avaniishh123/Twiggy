import { describe, expect, it } from "vitest";
import { SAVE_DELIVERY, TOOL_NAMES } from "@/server/agent/tools";
import { findDish, restaurants } from "../testing/data";
import { add, chat, newUser, part, phrase, script, seen, urls } from "./helpers";

describe("the agent and the MCP server", () => {
  it("offers the model all eight MCP tools and its own one for the address, and never a confirmation id", async () => {
    const user = await newUser();
    const text = phrase("hello");
    const turn = await chat(user, text, [{ text: "Hi!" }]);
    expect(turn.text).toBe("Hi!");
    const [request] = await seen(text);
    expect(request!.body.tools[0]!.functionDeclarations.map((t) => t.name)).toEqual([...TOOL_NAMES, SAVE_DELIVERY]);
    expect(JSON.stringify(request!.body).includes("confirmation_id")).toBe(false);
    expect(request!.headers["x-goog-api-key"]).toBe("test-key");
    expect(JSON.stringify(request!.body)).not.toContain(user.token);
  });

  it("runs the chosen tool and shows a true trace, cards and text", async () => {
    const user = await newUser({ diet: "veg" });
    const dish = findDish("Bengaluru", (d) => d.veg_type === "veg");
    const text = phrase("what do they have");
    const turn = await chat(user, text, [
      { tools: [{ name: "get_menu", input: { restaurant_id: dish.restaurant_id } }] },
      { text: `Try this one. [[${dish.id}]] [[D9999]]` },
    ]);
    expect(turn.tools).toHaveLength(1);
    expect(turn.tools[0]).toMatchObject({ name: "get_menu", status: "ok", input: { restaurant_id: dish.restaurant_id } });
    expect(turn.tools[0]!.ms).toBeGreaterThan(0);
    expect(turn.tools[0]!.summary).toContain(restaurants.get(dish.restaurant_id)!.name);
    // First "running", then "ok", both for the same call.
    const states = turn.events.flatMap((e) => (e.type === "part" && e.part.type === "tool" ? e.part.status : []));
    expect(states).toEqual(["running", "ok"]);
    expect(turn.text.trim()).toBe("Try this one.");
    // An id that no tool returned gets no card.
    expect(part(turn, "cards")!.cards).toMatchObject([{ kind: "dish", dish_id: dish.id, price: dish.price }]);
    expect(turn.usage).toMatchObject({ calls: 2, input_tokens: 200, output_tokens: 100 });
    const second = (await seen(text))[1]!;
    expect(JSON.stringify(second.body.contents.at(-1))).toContain(dish.name);
  });

  it("tells the model when a tool refuses its input", async () => {
    const user = await newUser();
    const text = phrase("bad input");
    const turn = await chat(user, text, [
      { tools: [{ name: "add_to_cart", input: { dish_id: "D0001", quantity: -4 } }, { name: "drop_tables", input: {} }] },
      { text: "Sorry." },
    ]);
    expect(turn.tools.map((t) => [t.name, t.status, t.code])).toEqual([
      ["add_to_cart", "error", "INVALID_TOOL_INPUT"], ["drop_tables", "blocked", "UNKNOWN_TOOL"],
    ]);
    const results = (await seen(text))[1]!.body.contents.at(-1)!.parts as { functionResponse: { response: object } }[];
    expect(results.map((r) => Object.keys(r.functionResponse.response))).toEqual([["error"], ["error"]]);
  });

  it("streams text in pieces", async () => {
    const user = await newUser();
    const text = phrase("tell me a story");
    const long = "Once upon a time there was a dosa that nobody wanted to share.";
    const turn = await chat(user, text, [{ text: long }]);
    const pieces = turn.events.filter((e) => e.type === "text");
    expect(pieces.length).toBeGreaterThan(5);
    expect(turn.text).toBe(long);
    expect(turn.events[0]!.type).toBe("start");
    expect(turn.events.at(-1)!.type).toBe("done");
  });

  it("sends the first piece before the answer is finished", async () => {
    const user = await newUser();
    const text = phrase("slow second step");
    await script(text, [{ text: "Let me look.", tools: [{ name: "view_cart" }] }, { text: "Done.", delayMs: 1200 }]);
    const started = performance.now();
    const r = await fetch(`${urls.genieUrl}/api/chat`, {
      method: "POST", headers: { authorization: `Bearer ${user.token}`, "content-type": "application/json" },
      body: JSON.stringify({ input: { kind: "message", text } }),
    });
    expect(r.headers.get("content-type")).toContain("text/event-stream");
    const reader = r.body!.pipeThrough(new TextDecoderStream()).getReader();
    let raw = "";
    while (!raw.includes("Let me")) raw += (await reader.read()).value ?? "";
    const first = performance.now() - started;
    while (!(await reader.read()).done);
    expect(performance.now() - started - first).toBeGreaterThan(900);
  });
});

describe("conversations", () => {
  it("remembers earlier turns and gives the model the real cart each time", async () => {
    const user = await newUser();
    const dish = findDish("Bengaluru");
    const first = phrase("add the cheap one");
    await chat(user, first, [{ tools: [add(dish.id)] }, { text: "Added one." }]);
    // The cart changes behind the conversation's back.
    await user.genie("/api/cart", "POST", { dish_id: dish.id, quantity: 3, mode: "set" });
    const second = phrase("make it two");
    const turn = await chat(user, second, [{ tools: [add(dish.id, 2)] }, { text: "Now two." }]);
    const messages = (await seen(second))[0]!.body.contents;
    expect(JSON.stringify(messages)).toContain(first);
    expect(JSON.stringify(messages.at(-1))).toContain('\\"quantity\\":3');
    expect((await user.cart()).items).toMatchObject([{ dish_id: dish.id, quantity: 2 }]);
    expect(turn.events.findLast((e) => e.type === "cart")).toMatchObject({ cart: { final_total: dish.price * 2 } });
  });

  it("only ever appends to the history it sends", async () => {
    const user = await newUser();
    const texts = [phrase("one"), phrase("two"), phrase("three")];
    for (const t of texts) await chat(user, t, [{ tools: [{ name: "view_cart" }] }, { text: "ok" }]);
    const sent = (await Promise.all(texts.map(seen))).flat().map((s) => s.body.contents.map((m) => JSON.stringify(m)));
    for (let i = 1; i < sent.length; i++) expect(sent[i]!.slice(0, sent[i - 1]!.length)).toEqual(sent[i - 1]);
  });

  it("stops a model that keeps searching", async () => {
    const user = await newUser();
    const text = phrase("a dish nobody has");
    await chat(user, text, [...Array.from({ length: 11 }, () => ({ tools: [{ name: "search_restaurants", input: { query: "nothing like it" } }] })), { text: "Nobody has it." }]);
    const last = (await seen(text)).map((s) => JSON.stringify(s.body.contents.at(-1)));
    const notes = last.map((l) => (/Call no more tools/.test(l) ? "answer" : /Do not search again/.test(l) ? "no search" : ""));
    expect(notes).toEqual(["", "", "", "", "", ...Array<string>(5).fill("no search"), "answer", "answer"]);
  });

  it("gives thought signatures back exactly where they were", async () => {
    const user = await newUser();
    const text = phrase("two at once");
    await chat(user, text, [{ text: "Looking.", tools: [{ name: "view_cart" }, { name: "view_cart" }] }, { text: "ok" }]);
    const next = phrase("and now");
    await chat(user, next, [{ text: "ok" }]);
    const [question, call, result, answer] = (await seen(next))[0]!.body.contents;
    expect(question!.role).toBe("user");
    // Only the first of the parallel calls carries one, as Gemini sends it.
    expect(call).toMatchObject({ role: "model", parts: [{ text: "Looking." }, { functionCall: { name: "view_cart" }, thoughtSignature: "c2ln" }, { functionCall: { name: "view_cart" } }] });
    expect(call!.parts[2]).not.toHaveProperty("thoughtSignature");
    const ids = (parts: Record<string, unknown>[], kind: string) => parts.flatMap((p) => (p[kind] ? (p[kind] as { id: string }).id : []));
    expect(ids(result!.parts, "functionResponse")).toEqual(ids(call!.parts, "functionCall"));
    expect(answer).toEqual({ role: "model", parts: [{ text: "ok" }, { text: "", thoughtSignature: "ZW5k" }] });
  });

  it("swaps one dish for another", async () => {
    const user = await newUser();
    const a = findDish("Chennai");
    const b = findDish("Chennai", (d) => d.restaurant_id === a.restaurant_id && d.id !== a.id);
    await chat(user, phrase("add a"), [{ tools: [add(a.id)] }, { text: "ok" }]);
    await chat(user, phrase("swap it"), [{ tools: [add(a.id, 0), add(b.id, 1)] }, { text: "swapped" }]);
    expect((await user.cart()).items.map((i) => i.dish_id)).toEqual([b.id]);
  });

  it("asks a clarifying question without touching anything", async () => {
    const user = await newUser();
    const turn = await chat(user, phrase("something nice"), [{ text: "Spicy or mild?" }]);
    expect(turn.tools).toEqual([]);
    expect(turn.text).toContain("?");
    expect((await user.cart()).items).toEqual([]);
  });

  it("lists, reopens and deletes conversations, without internal data", async () => {
    const user = await newUser();
    const text = phrase("remember me");
    await chat(user, text, [{ tools: [{ name: "view_cart" }] }, { text: "I will." }]);
    const list = (await user.genie("/api/conversations")).body.items;
    expect(list).toMatchObject([{ id: user.conversationId, title: text.slice(0, 60) }]);
    const { body } = await user.genie(`/api/conversations/${user.conversationId}`);
    expect(body.messages).toHaveLength(2);
    expect(body.messages[1].parts.map((p: { type: string }) => p.type)).toEqual(["tool", "text"]);
    expect(body).not.toHaveProperty("transcript");
    expect((await user.genie(`/api/conversations/${user.conversationId}`, "DELETE")).status).toBe(204);
    expect((await user.genie(`/api/conversations/${user.conversationId}`)).status).toBe(404);
  });

  it("answers one message at a time per user", async () => {
    const user = await newUser();
    const text = phrase("slow");
    await script(text, [{ text: "done", delayMs: 800 }]);
    const [a, b] = await Promise.all([user.say(text), new Promise((r) => setTimeout(r, 200)).then(() => user.say("hello?"))]);
    expect(a.text).toBe("done");
    expect(b.error?.code).toBe("GENIE_BUSY");
  });
});
