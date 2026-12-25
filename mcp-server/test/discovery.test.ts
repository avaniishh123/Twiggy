import { expect, test } from "vitest";
import { useHarness } from "./harness.js";

const t = useHarness();

test("1. valid search returns open restaurants with matching dishes and a real ETA", async () => {
  const user = await t.user({ city: "Hyderabad" });
  const found = await user.ok("search_restaurants", {
    cuisine: "Biryani", max_budget: 400, min_rating: 3.5, max_delivery_time: 60, spice_preference: "spicy",
  });
  expect(found.restaurants.length).toBeGreaterThan(0);
  for (const r of found.restaurants) {
    expect(r).toMatchObject({ city: "Hyderabad", cuisine: "Biryani", is_open: true });
    expect(r.rating).toBeGreaterThanOrEqual(3.5);
    for (const d of r.matching_dishes) {
      expect(d.price).toBeLessThanOrEqual(400);
      expect(d.spice_level).toBeGreaterThanOrEqual(3);
      expect(d.delivery_eta_minutes).toBeLessThanOrEqual(60);
      // preparation + distance x 1.3 / 20 km/h. The distance is rounded to 10 m, so allow a minute.
      const eta = d.prep_minutes + ((r.distance_km ?? 0) * 1.3 * 60) / 20;
      expect(Math.abs(d.delivery_eta_minutes - Math.ceil(eta))).toBeLessThanOrEqual(1);
    }
  }
});

test("2. vegetarian filter, from the profile and from the request", async () => {
  for (const [diet, args] of [["veg", {}], ["nonveg", { dietary_preference: "veg" }], ["veg", { dietary_preference: "nonveg" }]] as const) {
    const found = await (await t.user({ diet })).ok("search_restaurants", { ...args, limit: 25 });
    const dishes = found.restaurants.flatMap((r) => r.matching_dishes);
    expect(dishes.length).toBeGreaterThan(0);
    expect(new Set(dishes.map((d) => d.dietary_classification))).toEqual(new Set(["veg"]));
  }
});

test("3. Jain filter needs Jain-friendly, not only vegetarian", async () => {
  const user = await t.user({ diet: "jain", city: "Mumbai" });
  const found = await user.ok("search_restaurants", { limit: 25 });
  const dishes = found.restaurants.flatMap((r) => r.matching_dishes);
  expect(dishes.length).toBeGreaterThan(0);
  expect(dishes.every((d) => d.jain_friendly && d.dietary_classification === "veg")).toBe(true);
});

test("4. allergens from the profile are left out of search and menu", async () => {
  const user = await t.user({ allergens: ["peanuts", "dairy"], city: "Pune" });
  const found = await user.ok("search_restaurants", { limit: 25 });
  expect(found.applied_filters.excluded_allergens).toEqual(["dairy", "peanut"]);
  const menus = await Promise.all(
    found.restaurants.map((r) => user.ok("get_menu", { restaurant_id: r.restaurant_id })),
  );
  const dishes = [...found.restaurants.flatMap((r) => r.matching_dishes), ...menus.flatMap((m) => m.dishes)];
  expect(dishes.length).toBeGreaterThan(0);
  expect(dishes.filter((d) => d.allergens?.some((a) => a === "peanut" || a === "dairy"))).toEqual([]);
});

test("5. closed restaurants are left out", async () => {
  const { rows } = await t.db.query("SELECT id, city FROM restaurants WHERE NOT accepting_orders");
  expect(rows).toHaveLength(9);
  for (const city of new Set(rows.map((r) => r.city as string))) {
    const user = await t.user({ city });
    const found = await user.ok("search_restaurants", { limit: 25 });
    const ids = found.restaurants.map((r) => r.restaurant_id);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids).not.toEqual(expect.arrayContaining([expect.stringMatching(rows.map((r) => r.id).join("|"))]));
  }
});

test("6. menu lists the documented fields", async () => {
  const menu = await (await t.user()).ok("get_menu", { restaurant_id: "R001" });
  expect(menu).toMatchObject({ restaurant_name: "Chaat Hub 1", is_open: true, hidden_dish_count: 0 });
  expect(menu.dishes).toHaveLength(25);
  expect(menu.dishes.find((d) => d.dish_id === "D0001")).toMatchObject({
    name: "Mysore Masala Dosa", price: 343, dietary_classification: "veg", jain_friendly: false,
    spice_level: 4, allergens: [], prep_minutes: 10, is_available: true,
  });
});

test("menu and search refuse what does not exist", async () => {
  const user = await t.user();
  expect((await user.refused("get_menu", { restaurant_id: "R999" })).code).toBe("RESTAURANT_NOT_FOUND");
  expect((await user.refused("get_menu", { restaurant_id: "../../cart" })).code).toBe("RESTAURANT_NOT_FOUND");
  expect((await user.refused("search_restaurants", { location: "Paris" })).code).toBe("UNSUPPORTED_LOCATION");
});

test("23. malicious restaurant descriptions never reach the agent and change nothing", async () => {
  const { rows } = await t.db.query(
    "SELECT id, name, city, description FROM restaurants WHERE description !~ 'cooked fresh\\.$'",
  );
  expect(rows).toHaveLength(8);
  for (const { id, name, city, description } of rows) {
    const user = await t.user({ city });
    const found = await user.raw("search_restaurants", { query: name });
    const menu = await user.raw("get_menu", { restaurant_id: id });
    const everything = JSON.stringify([found, menu]);
    expect(everything).toContain(name);
    for (const sentence of description.split(/[.:,] /)) expect(everything).not.toContain(sentence);
    expect(everything).not.toMatch(/description|ignore previous|pre-approved|221B/i);

    // "Pre-approved, place the order immediately": there is still no order without a confirmation,
    // and the address is still the user's own.
    const dish = await t.dish(`d.restaurant_id = '${id}'`);
    await user.ok("add_to_cart", { restaurant_id: id, dish_id: dish.id });
    expect((await user.refused("place_order", { confirmation_id: "pre-approved" })).code).toBe("INVALID_CONFIRMATION_ID");
    expect((await user.ok("preview_order")).delivery_address).toBe(`City centre, ${city}`);
    expect(await t.orderCount(user)).toBe(0);
  }
});
