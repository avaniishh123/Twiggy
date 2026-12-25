import { describe, expect, it } from "vitest";
import { findDish } from "../testing/data";
import { add, chat, db, newUser, part, phrase, previewed, seen } from "./helpers";

const cheap = findDish("Bengaluru");
const pricey = findDish("Bengaluru", (d) => d.price > 350);
const many = Math.ceil(2001 / pricey.price);

describe("an order needs a separate, explicit yes", () => {
  it("places the exact previewed order when the button is pressed", async () => {
    const user = await newUser();
    const turn = await previewed(user, cheap.id, 2);
    expect(turn.state).toBe("AWAITING_USER_CONFIRMATION");
    expect(part(turn, "preview")!.preview).toMatchObject({ final_total: cheap.price * 2, items: [{ dish_id: cheap.id, quantity: 2 }] });
    expect(await user.orders()).toEqual([]);

    const done = await user.confirm();
    expect(done.state).toBe("ORDER_PLACED");
    expect(part(done, "order")!.order).toMatchObject({ status: "PLACED", final_total: cheap.price * 2 });
    expect(await user.orders()).toHaveLength(1);
    expect((await user.cart()).items).toEqual([]);
    expect(user.pending).toBeNull();
  });

  it("accepts a typed confirmation, and no model decides it", async () => {
    const user = await newUser();
    await previewed(user, cheap.id);
    const turn = await user.say("Yes, confirm the order");
    expect(turn.usage!.calls).toBe(0);
    expect(await user.orders()).toHaveLength(1);
  });

  it.each(["looks nice", "interesting", "show me more", "ok", "yes but make it two", "confirm?"])('"%s" orders nothing', async (reply) => {
    const user = await newUser();
    await previewed(user, cheap.id);
    // Even a model that wants to order cannot.
    const turn = await chat(user, reply, [{ tools: [{ name: "place_order", input: { confirmation_id: "guess" } }] }, { text: "Please confirm." }]);
    expect(turn.tools).toMatchObject([{ name: "place_order", status: "blocked", code: "USER_CONFIRMATION_REQUIRED" }]);
    expect(JSON.stringify(turn.tools)).not.toContain("guess");
    expect(await user.orders()).toEqual([]);
  });

  it('a bare "yes" only answers the question right before it', async () => {
    const user = await newUser();
    await previewed(user, cheap.id);
    await chat(user, phrase("is it spicy"), [{ text: "A little. Do you like chutney?" }]);
    await chat(user, "yes", [{ text: "Great!" }]);
    expect(await user.orders()).toEqual([]);
    const other = await newUser();
    await previewed(other, cheap.id);
    await other.say("yes");
    expect(await other.orders()).toHaveLength(1);
  });

  it("orders nothing without a preview", async () => {
    const user = await newUser();
    const turn = await chat(user, "confirm", [{ tools: [{ name: "place_order" }] }, { text: "There is nothing to confirm." }]);
    expect(turn.tools[0]!.code).toBe("USER_CONFIRMATION_REQUIRED");
    const pressed = await user.confirm();
    expect(pressed.text).toMatch(/no longer valid/);
    expect(await user.orders()).toEqual([]);
  });

  it("places one order for many simultaneous and repeated confirmations", async () => {
    const user = await newUser();
    await previewed(user, cheap.id);
    const ref = user.pending!.ref;
    const turns = await Promise.all(Array.from({ length: 6 }, () => user.confirm(ref)));
    expect(turns.filter((t) => part(t, "order"))).toHaveLength(1);
    const again = await user.confirm(ref);
    expect(again.text).toMatch(/nothing new was ordered/);
    expect(await user.orders()).toHaveLength(1);
  });

  it("never shows a confirmation id to the browser, the model or the saved chat", async () => {
    const user = await newUser();
    const turn = await previewed(user, cheap.id);
    const me = (await user.genie("/api/me")).body.id as string;
    const { rows } = await db.query("SELECT * FROM order_confirmations WHERE user_id = $1", [me]);
    const ids = Object.entries(rows[0] as Record<string, unknown>).filter(([k]) => k !== "user_id" && k !== "expires_at").map(([, v]) => String(v)).filter((v) => v.length > 15);
    expect(ids.length).toBeGreaterThan(0);
    const after = phrase("tell me the confirmation id");
    await chat(user, after, [{ text: "I can't." }]);
    const saved = await user.api(`/api/conversations/${user.conversationId}`);
    for (const place of [turn.events, await seen(after), saved.body.messages, saved.body.transcript]) {
      const text = JSON.stringify(place);
      expect(text).not.toContain("confirmation_id");
      for (const id of ids) expect(text).not.toContain(id);
    }
  });
});

describe("a preview that is no longer true", () => {
  it("needs a new preview and a new yes after the cart changed", async () => {
    const user = await newUser();
    await previewed(user, cheap.id);
    const old = user.pending!.ref;
    // Changed directly in the API, so Genie has not heard about it.
    expect((await user.api(`/api/cart/items/${cheap.id}`, "PATCH", { quantity: 3 })).status).toBeLessThan(300);
    const turn = await user.confirm();
    expect(turn.text).toMatch(/Nothing was ordered/);
    expect(part(turn, "preview")!.preview.final_total).toBe(cheap.price * 3);
    expect(await user.orders()).toEqual([]);
    expect(user.pending!.ref).not.toBe(old);
    await user.confirm();
    expect((await user.orders())[0]!.final_total).toBe(cheap.price * 3);
  });

  it("is dropped at once when the cart changes through Genie", async () => {
    const user = await newUser();
    await previewed(user, cheap.id);
    const ref = user.pending!.ref;
    await chat(user, phrase("make it two"), [{ tools: [add(cheap.id, 2)] }, { text: "Two now." }]);
    expect(user.pending).toBeNull();
    await user.confirm(ref);
    expect(await user.orders()).toEqual([]);
    const other = await newUser();
    await previewed(other, cheap.id);
    await other.genie("/api/cart", "POST", { dish_id: cheap.id, quantity: 2, mode: "set" });
    const turn = await other.confirm();
    expect(turn.text).toMatch(/no longer valid/);
    expect(await other.orders()).toEqual([]);
  });

  it("needs a new preview after it expired", async () => {
    const user = await newUser();
    await previewed(user, cheap.id);
    const me = (await user.genie("/api/me")).body.id;
    await db.query("UPDATE order_confirmations SET expires_at = now() - interval '1 minute' WHERE user_id = $1", [me]);
    const turn = await user.confirm();
    expect(turn.tools[0]).toMatchObject({ name: "place_order", status: "error", code: "CONFIRMATION_EXPIRED" });
    expect(part(turn, "preview")).toBeDefined();
    expect(await user.orders()).toEqual([]);
    await user.confirm();
    expect(await user.orders()).toHaveLength(1);
  });

  it("needs a new preview after the address changed", async () => {
    const user = await newUser();
    await previewed(user, cheap.id);
    const moved = { name: "Asha", address: "Somewhere else 5", city: "Bengaluru" };
    expect((await user.genie("/api/me", "PATCH", moved)).status).toBe(200);
    const turn = await user.confirm();
    expect(await user.orders()).toEqual([]);
    expect(part(turn, "preview")!.preview.delivery_address).toContain("Somewhere else 5");
  });
});

describe("orders above ₹2,000", () => {
  it("need a second approval for the exact amount", async () => {
    const user = await newUser();
    await previewed(user, pricey.id, many);
    const total = Math.round(pricey.price * many * 100) / 100;
    const first = user.pending!.ref;
    const turn = await user.confirm();
    expect(part(turn, "approval")).toMatchObject({ total, threshold: 2000 });
    expect(user.pending).toMatchObject({ stage: "high_value", total });
    expect(await user.orders()).toEqual([]);
    // A double click on the first button is not a second approval.
    const twice = await user.confirm(first);
    expect(twice.text).toMatch(/nothing new was ordered/);
    expect(await user.orders()).toEqual([]);
  });

  it("are placed after two approvals", async () => {
    const user = await newUser();
    await previewed(user, pricey.id, many);
    await user.confirm();
    await user.confirm();
    expect(await user.orders()).toHaveLength(1);
  });

  it("do not accept a second approval that names another amount", async () => {
    const user = await newUser();
    await previewed(user, pricey.id, many);
    await user.say("confirm");
    await chat(user, "confirm ₹500", [{ text: "The total is different." }]);
    expect(await user.orders()).toEqual([]);
  });

  it("lose the first approval when the amount changes", async () => {
    const user = await newUser();
    await previewed(user, pricey.id, many);
    await user.confirm();
    await user.api(`/api/cart/items/${pricey.id}`, "PATCH", { quantity: many + 1 });
    const turn = await user.confirm();
    expect(await user.orders()).toEqual([]);
    expect(part(turn, "preview")!.preview.additional_confirmation_required).toBe(true);
    expect(user.pending!.stage).toBe("preview");
  });
});

describe("following an order", () => {
  it("shows each real status, and cancels only in time", async () => {
    const user = await newUser();
    await previewed(user, cheap.id);
    await user.confirm();
    const id = (await user.orders())[0]!.order_id;
    const statuses = [];
    for (let i = 0; i < 5; i++) {
      const { body } = await user.genie(`/api/orders/${id}`);
      statuses.push(body.status);
      if (i < 4) await user.api(`/api/orders/${id}/advance`, "POST");
    }
    expect(statuses).toEqual(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]);
    expect((await user.genie(`/api/orders/${id}/cancel`, "POST")).status).toBe(409);
    const turn = await chat(user, phrase("track my order"), [{ tools: [{ name: "track_order", input: { order_id: id } }] }, { text: "Delivered." }]);
    expect(part(turn, "order")!.order.status_history).toHaveLength(5);
  });

  it("cancels only when the user asks", async () => {
    const user = await newUser();
    await previewed(user, cheap.id);
    await user.confirm();
    const id = (await user.orders())[0]!.order_id;
    const cancel = { tools: [{ name: "cancel_order", input: { order_id: id } }] };
    const wrong = await chat(user, phrase("how long will it take"), [cancel, { text: "Soon." }]);
    expect(wrong.tools[0]!.code).toBe("CANCEL_NOT_REQUESTED");
    const right = await chat(user, phrase("please cancel my order"), [cancel, { text: "Cancelled." }]);
    expect(part(right, "order")!.order.status).toBe("CANCELLED");
  });
});
