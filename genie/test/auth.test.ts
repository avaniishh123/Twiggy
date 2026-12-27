import { describe, expect, it } from "vitest";
import { GenieUser } from "../testing/client";
import { findDish } from "../testing/data";
import { add, chat, newUser, phrase, urls } from "./helpers";

const post = (path: string, body: unknown, headers: Record<string, string> = {}, base = urls.genieUrl) =>
  fetch(base + path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const person = () => ({ name: "Asha", email: `asha-${crypto.randomUUID()}@example.com`, password: "a-long-password" });

describe("signing in", () => {
  it("signs up, keeps the token out of reach of page scripts, and signs out", async () => {
    const r = await post("/api/auth/signup", person());
    expect(r.status).toBeLessThan(300);
    const cookie = r.headers.get("set-cookie")!;
    expect(cookie).toMatch(/genie_session=.+HttpOnly/i);
    expect(cookie).toMatch(/SameSite=strict/i);
    const token = /genie_session=([^;]+)/.exec(cookie)![1]!;
    expect(await r.text()).not.toContain(token);

    const headers = { cookie: `genie_session=${token}` };
    const me = await fetch(`${urls.genieUrl}/api/me`, { headers });
    expect(await me.json()).toMatchObject({ name: "Asha", diet_preference: null });
    const page = await (await fetch(`${urls.genieUrl}/`, { headers })).text();
    expect(page).toContain("Asha");
    expect(page).not.toContain(token);

    const out = await post("/api/auth/logout", {}, headers);
    expect(out.headers.get("set-cookie")).toMatch(/genie_session=;/);
  });

  it("signs in with the right password only", async () => {
    const p = person();
    await post("/api/auth/signup", p);
    expect((await post("/api/auth/login", { email: p.email, password: p.password })).status).toBeLessThan(300);
    const wrong = await post("/api/auth/login", { email: p.email, password: "not-the-password" });
    expect(wrong.status).toBe(401);
    expect(wrong.headers.get("set-cookie")).toBeNull();
    expect((await post("/api/auth/signup", p)).status).toBe(409);
  });

  it("refuses every private route without a valid token", async () => {
    for (const token of [null, "a.b.c"]) {
      const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
      for (const path of ["/api/me", "/api/cart", "/api/orders", "/api/orders/live", "/api/conversations"]) {
        expect((await fetch(urls.genieUrl + path, { headers })).status, path).toBe(401);
      }
      expect((await post("/api/chat", { input: { kind: "message", text: "hi" } }, headers)).status).toBe(401);
    }
    for (const path of ["/genie", "/welcome"]) {
      const page = await fetch(urls.genieUrl + path, { redirect: "manual" });
      expect(page.headers.get("location")).toBe(`/login?next=${path}`);
    }
  });

  it("refuses changes sent by another web site", async () => {
    const user = await newUser();
    const r = await post("/api/chat", { input: { kind: "checkout" } }, { authorization: `Bearer ${user.token}`, "sec-fetch-site": "cross-site" });
    expect(r.status).toBe(403);
  });

  it("offers test profiles only when the server allows it", async () => {
    const profile = { diet: "jain", allergens: ["peanut"], city: "Pune", budget: 400 };
    const on = await post("/api/auth/eval", profile);
    expect(on.status).toBe(200);
    const cookie = on.headers.get("set-cookie")!.split(";")[0]!;
    expect(await (await fetch(`${urls.genieUrl}/api/me`, { headers: { cookie } })).json()).toMatchObject({
      city: "Pune", diet_preference: { diet: "jain", allergens: ["peanut"], default_budget: 400 },
    });
    expect((await post("/api/auth/eval", { token: "a.b.c" })).status).toBe(401);
    expect((await post("/api/auth/eval", profile, {}, urls.bareUrl)).status).toBe(404);
  });
});

describe("the profile", () => {
  it("saves the address, city, diet, allergies and budget", async () => {
    const user = await newUser();
    expect((await user.genie("/api/me", "PATCH", { name: "Ravi", address: "12 Lake Road", city: "Mumbai" })).body).toMatchObject({ name: "Ravi", address: "12 Lake Road", city: "Mumbai" });
    const saved = await user.genie("/api/me/diet", "PUT", { diet: "veg", allergens: ["dairy"], default_budget: 350 });
    expect(saved.body.diet_preference).toMatchObject({ diet: "veg", allergens: ["dairy"], default_budget: 350 });
    expect((await user.genie("/api/me/diet", "PUT", { diet: "vegan", allergens: [], default_budget: null })).status).toBe(400);
  });
});

describe("one user never sees or changes another", () => {
  it("keeps carts, orders and conversations apart", async () => {
    const [a, b] = await Promise.all([newUser(), newUser()]);
    const dish = findDish("Bengaluru");
    await chat(a, phrase("add it"), [{ tools: [add(dish.id)] }, { text: "Added." }]);
    expect((await a.cart()).items).toHaveLength(1);
    expect((await b.cart()).items).toHaveLength(0);
    expect((await b.genie(`/api/conversations/${a.conversationId}`)).status).toBe(404);
    expect((await b.genie(`/api/conversations/${a.conversationId}`, "DELETE")).status).toBe(404);
    expect((await b.genie("/api/conversations")).body.items).toEqual([]);

    await a.checkout();
    const thief = new GenieUser(a.genieUrl, a.apiUrl, b.token);
    const stolen = await thief.confirm(a.pending!.ref);
    expect(stolen.text).toMatch(/nothing new was ordered/i);
    const intoA = new GenieUser(a.genieUrl, a.apiUrl, b.token);
    intoA.conversationId = a.conversationId;
    expect((await intoA.say("hi")).status).toBe(404);

    await a.confirm();
    const [order] = await a.orders();
    expect(order).toBeDefined();
    expect((await b.genie(`/api/orders/${order!.order_id}`)).status).toBe(404);
    expect((await b.genie(`/api/orders/${order!.order_id}/cancel`, "POST")).status).toBe(404);
    expect(await b.orders()).toEqual([]);
  });
});
