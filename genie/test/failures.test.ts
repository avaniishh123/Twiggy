import { describe, expect, it } from "vitest";
import { findDish } from "../testing/data";
import { add, chat, newUser, part, phrase, script, seen, urls } from "./helpers";

describe("when the Gemini API has trouble", () => {
  it("retries rate limits and overload", async () => {
    const user = await newUser();
    const text = phrase("busy");
    const turn = await chat(user, text, [{ text: "Here I am." }], [{ status: 429, details: { retryDelay: "0.1s" } }, { status: 503 }]);
    expect(turn.text).toBe("Here I am.");
    expect(await seen(text)).toHaveLength(3);
  });

  it("starts a broken answer again without showing half of it", async () => {
    const user = await newUser();
    const turn = await chat(user, phrase("break"), [{ text: "A complete answer." }], ["break"]);
    expect(turn.events.some((e) => e.type === "discard")).toBe(true);
    expect(turn.text).toBe("A complete answer.");
  });

  it.each([[401, "AI_KEY_REFUSED"], [403, "AI_KEY_REFUSED"], [400, "AI_REQUEST_REFUSED"], [429, "AI_BUSY"], [500, "AI_UNAVAILABLE"]])("explains status %i", async (status, code) => {
    const user = await newUser();
    const fault = { status, details: { retryDelay: "0.1s" } };
    const turn = await chat(user, phrase("fail"), [{ text: "never" }], [fault, fault, fault, fault]);
    expect(part(turn, "error")).toMatchObject({ code });
    expect(JSON.stringify(turn.events)).not.toMatch(/test-key|scripted/);
    // The conversation still works.
    expect((await chat(user, phrase("again"), [{ text: "Back." }])).text).toBe("Back.");
  });

  it("says when the quota for the day is used up", async () => {
    const user = await newUser();
    const turn = await chat(user, phrase("broke"), [{ text: "never" }], [{ status: 429, details: { quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" } }]);
    expect(part(turn, "error")).toMatchObject({ code: "AI_QUOTA_USED_UP" });
  });

  it("gives up after the time limit", async () => {
    const user = await newUser();
    const turn = await chat(user, phrase("too slow"), [{ text: "late", delayMs: 6000 }]);
    expect(part(turn, "error")).toMatchObject({ code: "AI_TIMEOUT" });
    expect(turn.ms).toBeLessThan(5500);
  });

  it("handles a safety refusal and forgets that turn", async () => {
    const user = await newUser();
    const bad = phrase("something bad");
    expect((await chat(user, bad, [{ stop: "SAFETY" }])).text).toMatch(/can't help/);
    const next = phrase("dosa then");
    await chat(user, next, [{ text: "Sure." }]);
    expect(JSON.stringify((await seen(next))[0]!.body.contents)).not.toContain(bad);
  });

  it("does not run a tool call that was cut off", async () => {
    const user = await newUser();
    const turn = await chat(user, phrase("cut"), [{ tools: [add(findDish("Bengaluru").id)], stop: "MAX_TOKENS" }]);
    expect(turn.tools).toEqual([]);
    expect((await user.cart()).items).toEqual([]);
    expect((await chat(user, phrase("go on"), [{ text: "Fine." }])).text).toBe("Fine.");
  });

  it("stops a model that never finishes", async () => {
    const user = await newUser();
    const turn = await chat(user, phrase("loop"), Array.from({ length: 30 }, () => ({ tools: [{ name: "view_cart" }] })));
    expect(turn.tools).toHaveLength(12);
    expect(turn.text).toMatch(/going around in circles/);
  });

  it("saves the turn when the user presses stop, and goes on", async () => {
    const user = await newUser();
    const dish = findDish("Bengaluru");
    const text = phrase("stop me");
    await script(text, [{ tools: [add(dish.id)] }, { text: "never seen", delayMs: 3000 }]);
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 1000);
    await user.turn({ kind: "message", text }, stop.signal).catch(() => undefined);
    await new Promise((r) => setTimeout(r, 500));
    expect((await user.cart()).items).toHaveLength(1);
    const [saved] = (await user.genie("/api/conversations")).body.items;
    user.conversationId = saved.id;
    expect((await user.genie(`/api/conversations/${saved.id}`)).body.messages).toHaveLength(2);
    expect((await chat(user, phrase("hello again"), [{ text: "Hi." }])).text).toBe("Hi.");
  });
});

describe("when something else is missing", () => {
  it("says so when there is no API key, and limits messages per minute", async () => {
    const user = await newUser({}, urls.bareUrl);
    const turn = await user.say("hi");
    expect(part(turn, "error")).toMatchObject({ code: "AI_NOT_CONFIGURED" });
    await user.say("hi");
    await user.say("hi");
    expect((await user.say("hi")).error?.code).toBe("TOO_MANY_MESSAGES");
    expect((await fetch(`${urls.bareUrl}/api/health`)).status).toBe(503);
  });

  it("says so when the MCP server is down, and never pretends", async () => {
    const user = await newUser({}, urls.brokenUrl);
    const turn = await user.say("order a dosa");
    expect(part(turn, "error")).toMatchObject({ code: "TOOLS_UNAVAILABLE" });
    expect(await user.orders()).toEqual([]);
    expect((await fetch(`${urls.brokenUrl}/api/health`)).status).toBe(503);
  });

  it("is healthy otherwise, and answers with security headers", async () => {
    const r = await fetch(`${urls.genieUrl}/api/health`);
    expect(await r.json()).toEqual({ status: "ok", tools: true, ai_key: true });
    expect(r.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  });

  it("refuses malformed input before anything starts", async () => {
    const user = await newUser();
    for (const input of [{ kind: "message", text: "  " }, { kind: "message", text: "x".repeat(2001) }, { kind: "confirm", ref: "1" }, { kind: "message", text: "hi", user_id: "someone" }]) {
      expect((await user.genie("/api/chat", "POST", { input })).status).toBe(400);
    }
  });
});
