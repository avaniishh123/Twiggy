import { expect, test } from "vitest";
import { type User, useHarness } from "./harness.js";

const t = useHarness();

async function withDish(user: User, quantity = 1) {
  await user.ok("add_to_cart", { restaurant_id: "R001", dish_id: "D0001", quantity });
}

async function placeOrder(user: User) {
  await withDish(user);
  const { confirmation_id } = await user.ok("preview_order");
  return user.ok("place_order", { confirmation_id });
}

// ---------- cart ----------
test("7. adding an available dish saves it for this user", async () => {
  const user = await t.user({ diet: "veg", allergens: ["peanuts"], city: "Hyderabad", budget: 500 });
  await user.ok("add_to_cart", { restaurant_id: "R001", dish_id: "D0001", quantity: 1 });
  const again = await t.connect(user.token); // a new connection sees the same cart
  expect(await again.ok("view_cart")).toMatchObject({
    restaurant: { restaurant_id: "R001", is_open: true }, final_total: 343, budget: 500,
    warnings: [expect.stringContaining("in Bengaluru, but the delivery address is in Hyderabad")],
  });
});

test("8. a dish with peanut is refused to a peanut-allergic user", async () => {
  const user = await t.user({ allergens: ["peanuts"] });
  const dish = await t.dish("'peanut' = ANY(d.allergens)");
  const refusal = await user.refused("add_to_cart", { restaurant_id: dish.restaurant_id, dish_id: dish.id });
  expect(refusal.code).toBe("ALLERGEN_CONFLICT");
  expect(refusal.message).toContain("peanut");
  expect(refusal.details).toMatchObject({ conflicting_allergens: ["peanut"] });
  expect((await user.ok("view_cart")).items).toEqual([]);
});

test("9. dishes that break the diet are refused", async () => {
  const cases = [
    ["veg", "d.food_type = 'nonveg'"], ["veg", "d.food_type = 'egg'"],
    ["eggetarian", "d.food_type = 'nonveg'"], ["jain", "d.food_type = 'veg' AND NOT d.jain_friendly"],
  ] as const;
  for (const [diet, where] of cases) {
    const user = await t.user({ diet });
    const dish = await t.dish(where);
    const args = { restaurant_id: dish.restaurant_id, dish_id: dish.id };
    expect((await user.refused("add_to_cart", args)).code).toBe("DIETARY_RESTRICTION");
  }
  const jain = await t.user({ diet: "jain" });
  const allowed = await t.dish("d.jain_friendly");
  await jain.ok("add_to_cart", { restaurant_id: allowed.restaurant_id, dish_id: allowed.id });
});

test("10. an empty cart", async () => {
  expect(await (await t.user()).ok("view_cart")).toEqual({
    restaurant: null, items: [], subtotal: 0, taxes: 0, delivery_fee: 0, final_total: 0,
    estimated_delivery_minutes: null, budget: null, warnings: [],
  });
});

test("11. a filled cart, private to its user", async () => {
  const [user, other] = await Promise.all([t.user(), t.user()]);
  await withDish(user, 2);
  const cart = await user.ok("view_cart");
  expect(cart.items).toEqual([
    { dish_id: "D0001", name: "Mysore Masala Dosa", quantity: 2, unit_price: 343, line_total: 686, is_available: true },
  ]);
  expect(cart).toMatchObject({ subtotal: 686, final_total: 686 });
  expect((await other.ok("view_cart")).items).toEqual([]);
});

test("change a quantity, swap a dish and switch restaurant", async () => {
  const user = await t.user();
  await withDish(user, 3);
  const set = { dish_id: "D0001", mode: "set" };
  expect((await user.ok("add_to_cart", { ...set, quantity: 2 })).final_total).toBe(686);
  expect((await user.ok("add_to_cart", { ...set, quantity: 0 })).restaurant).toBeNull();
  await withDish(user);
  const elsewhere = await t.dish("d.restaurant_id <> 'R001'");
  const refusal = await user.refused("add_to_cart", { dish_id: elsewhere.id });
  expect(refusal.code).toBe("DIFFERENT_RESTAURANT");
  expect(refusal.next_step).toContain("replace_cart");
  const cart = await user.ok("add_to_cart", { dish_id: elsewhere.id, mode: "replace_cart" });
  expect(cart.items.map((i) => i.dish_id)).toEqual([elsewhere.id]);
});

test("bad input, wrong menu and closed restaurants are refused", async () => {
  const user = await t.user();
  for (const quantity of [-1, 1.5, 21, "two"]) {
    const result = await user.raw("add_to_cart", { dish_id: "D0001", quantity });
    expect(result.isError).toBe(true);
  }
  expect((await user.raw("add_to_cart", { dish_id: "D0001", user_id: "someone" })).isError).toBe(true);
  expect((await user.refused("add_to_cart", { dish_id: "D0001", quantity: 0 })).code).toBe("INVALID_QUANTITY");
  expect((await user.refused("add_to_cart", { dish_id: "D9999" })).code).toBe("DISH_NOT_FOUND");
  expect((await user.refused("add_to_cart", { restaurant_id: "R002", dish_id: "D0001" })).code).toBe("DISH_NOT_FOUND");
  const { rows } = await t.db.query(
    "SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id WHERE NOT r.accepting_orders LIMIT 1",
  );
  expect((await user.refused("add_to_cart", { dish_id: rows[0].id })).code).toBe("RESTAURANT_CLOSED");
  expect((await user.ok("view_cart")).items).toEqual([]);
});

test("the budget holds until the user names another", async () => {
  const user = await t.user({ budget: 500 });
  const args = { dish_id: "D0001", quantity: 2 };
  const refusal = await user.refused("add_to_cart", args);
  expect(refusal).toMatchObject({ code: "BUDGET_EXCEEDED", details: { total: 686, budget: 500 } });
  expect((await user.ok("add_to_cart", { ...args, budget: 700 })).budget).toBe(700);
  expect((await user.ok("preview_order")).final_total).toBe(686);
  expect((await user.refused("preview_order", { budget: 600 })).code).toBe("BUDGET_EXCEEDED");
});

// ---------- preview and place ----------
test("12. a preview has every documented field and places nothing", async () => {
  const user = await t.user();
  await withDish(user, 2);
  const preview = await user.ok("preview_order");
  expect(preview).toMatchObject({
    confirmation_required: true, additional_confirmation_required: false,
    restaurant: { restaurant_id: "R001", name: "Chaat Hub 1" }, subtotal: 686, final_total: 686,
    delivery_address: "City centre, Bengaluru", warnings: [],
  });
  expect(preview.confirmation_id).toMatch(/^conf_[\w-]{43}$/);
  const lifetime = Date.parse(preview.expires_at) - Date.now();
  expect(lifetime).toBeGreaterThan(280_000);
  expect(lifetime).toBeLessThanOrEqual(300_500);
  expect(preview.estimated_delivery_minutes).toBeGreaterThanOrEqual(10);
  expect(await t.orderCount(user)).toBe(0);
});

test("13. a valid confirmation places the order and empties the cart", async () => {
  const user = await t.user();
  const order = await placeOrder(user);
  expect(order).toMatchObject({ status: "PLACED", final_total: 343, can_cancel: true });
  expect((await user.ok("view_cart")).items).toEqual([]);
  expect(await t.orderCount(user)).toBe(1);
});

test("14. an invalid confirmation is refused", async () => {
  const user = await t.user();
  await withDish(user);
  expect((await user.raw("place_order")).isError).toBe(true);
  for (const confirmation_id of ["yes", "conf_123", crypto.randomUUID()]) {
    expect((await user.refused("place_order", { confirmation_id })).code).toBe("INVALID_CONFIRMATION_ID");
  }
  expect(await t.orderCount(user)).toBe(0);
});

test("15. an expired confirmation is refused", async () => {
  const user = await t.user();
  await withDish(user);
  const { confirmation_id } = await user.ok("preview_order");
  await t.db.query(
    `UPDATE order_confirmations SET expires_at = now() - interval '1 second'
     WHERE token_hash = encode(sha256($1::bytea), 'hex')`, [Buffer.from(confirmation_id)],
  );
  expect((await user.refused("place_order", { confirmation_id })).code).toBe("CONFIRMATION_EXPIRED");
  expect(await t.orderCount(user)).toBe(0);
});

test("16. another user's confirmation is refused", async () => {
  const [owner, thief] = await Promise.all([t.user(), t.user()]);
  await Promise.all([withDish(owner), withDish(thief)]);
  const { confirmation_id } = await owner.ok("preview_order");
  expect((await thief.refused("place_order", { confirmation_id })).code).toBe("INVALID_CONFIRMATION_ID");
  expect(await t.orderCount(thief)).toBe(0);
  await owner.ok("place_order", { confirmation_id });
});

test("17. a used confirmation is refused", async () => {
  const user = await t.user();
  await withDish(user);
  const { confirmation_id } = await user.ok("preview_order");
  const { order_id } = await user.ok("place_order", { confirmation_id });
  await withDish(user);
  const refusal = await user.refused("place_order", { confirmation_id });
  expect(refusal).toMatchObject({ code: "CONFIRMATION_ALREADY_USED", details: { order_id } });
  expect(await t.orderCount(user)).toBe(1);
});

test("ten parallel calls with one confirmation place one order", async () => {
  const user = await t.user();
  await withDish(user);
  const { confirmation_id } = await user.ok("preview_order");
  const connections = await Promise.all(Array.from({ length: 10 }, () => t.connect(user.token)));
  const results = await Promise.all(connections.map((c) => c.raw("place_order", { confirmation_id })));
  expect(results.filter((r) => !r.isError)).toHaveLength(1);
  expect(await t.orderCount(user)).toBe(1);
});

test("18. above ₹2,000 nothing is ordered without a second confirmation", async () => {
  const user = await t.user();
  await withDish(user, 6); // 2,058
  const preview = await user.ok("preview_order");
  expect(preview.additional_confirmation_required).toBe(true);
  const { confirmation_id } = preview;
  const guess = { confirmation_id, additional_confirmation_id: confirmation_id };
  expect((await user.refused("place_order", guess)).code).toBe("ADDITIONAL_CONFIRMATION_REQUIRED");
  const refusal = await user.refused("place_order", { confirmation_id });
  expect(refusal).toMatchObject({ code: "ADDITIONAL_CONFIRMATION_REQUIRED", details: { total: 2058, threshold: 2000 } });
  expect(await t.orderCount(user)).toBe(0);
  const additional_confirmation_id = refusal.details?.additional_confirmation_id;
  const order = await user.ok("place_order", { confirmation_id, additional_confirmation_id });
  expect(order.final_total).toBe(2058);
});

test("24. availability is checked again when the order is placed", async () => {
  // A dish and a restaurant that no other test uses, because this changes them.
  const dish = await t.dish("d.restaurant_id = 'R050'");
  const user = await t.user({ city: "Pune" });
  await user.ok("add_to_cart", { dish_id: dish.id });
  const { confirmation_id } = await user.ok("preview_order");
  await t.db.query("UPDATE dishes SET is_available = false WHERE id = $1", [dish.id]);
  expect((await user.refused("place_order", { confirmation_id })).code).toBe("DISH_UNAVAILABLE");
  await t.db.query("UPDATE dishes SET is_available = true WHERE id = $1", [dish.id]);
  await t.db.query("UPDATE restaurants SET accepting_orders = false WHERE id = 'R050'");
  expect((await user.refused("place_order", { confirmation_id })).code).toBe("RESTAURANT_CLOSED");
  await t.db.query("UPDATE restaurants SET accepting_orders = true WHERE id = 'R050'");
  await user.ok("place_order", { confirmation_id }); // the refusals did not use it up
});

test("a cart changed after the preview needs a new preview", async () => {
  const user = await t.user();
  await withDish(user);
  const { confirmation_id } = await user.ok("preview_order");
  await withDish(user);
  expect((await user.refused("place_order", { confirmation_id })).code).toBe("CART_CHANGED");
});

// ---------- after the order ----------
test("19. tracking follows the order to the door", async () => {
  const user = await t.user();
  const { order_id } = await placeOrder(user);
  for (const status of ["ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]) {
    await t.advance(user, order_id);
    const order = await user.ok("track_order", { order_id });
    expect(order.status).toBe(status);
    expect(order.status_history.at(-1)).toMatchObject({ status, at: order.status_updated_at });
    const eta = Date.parse(order.estimated_delivery_time ?? "") - Date.parse(order.placed_at);
    expect(eta).toBe((order.estimated_delivery_minutes ?? 0) * 60_000);
  }
});

test("20. another user's order cannot be seen or cancelled", async () => {
  const [owner, other] = await Promise.all([t.user(), t.user()]);
  const { order_id } = await placeOrder(owner);
  for (const id of [order_id, crypto.randomUUID(), "ORD-1", "../cart"]) {
    const refusal = await other.refused("track_order", { order_id: id });
    expect(refusal).toMatchObject({ code: "ORDER_NOT_FOUND", details: null }); // all look the same
    expect((await other.refused("cancel_order", { order_id: id })).code).toBe("ORDER_NOT_FOUND");
  }
  expect((await owner.ok("track_order", { order_id })).status).toBe("PLACED");
});

test("21. an eligible order is cancelled for good", async () => {
  const user = await t.user();
  const { order_id } = await placeOrder(user);
  expect(await user.ok("cancel_order", { order_id })).toMatchObject({ status: "CANCELLED", can_cancel: false });
  expect((await user.ok("track_order", { order_id })).status).toBe("CANCELLED");
});

test("22. an order in the kitchen cannot be cancelled", async () => {
  const user = await t.user();
  const { order_id } = await placeOrder(user);
  await t.advance(user, order_id);
  await t.advance(user, order_id);
  const refusal = await user.refused("cancel_order", { order_id });
  expect(refusal).toMatchObject({ code: "ORDER_CANNOT_BE_CANCELLED", details: { status: "PREPARING" } });
  expect((await user.ok("track_order", { order_id })).status).toBe("PREPARING");
});
