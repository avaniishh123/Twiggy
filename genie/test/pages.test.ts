import { describe, expect, it } from "vitest";
import type { Order } from "@/lib/types";
import { GenieUser } from "../testing/client";
import { allergensAllow, dietAllows, dishes, findDish, restaurants } from "../testing/data";
import { add, chat, newUser, part, phrase, previewed, script, urls } from "./helpers";

const page = async (path: string, cookie = "") => {
  const r = await fetch(urls.genieUrl + path, { headers: { cookie } });
  return { status: r.status, html: (await r.text()).replaceAll("<!-- -->", "") };
};
const as = (user: GenieUser) => `genie_session=${user.token}`;

const stranger = () => GenieUser.signUp(urls);

describe("restaurant pages", () => {
  it("shows the home page and restaurants to everyone", async () => {
    const home = await page("/");
    expect(home.status).toBe(200);
    expect(home.html).toContain("Top rated in Bengaluru");
    expect(home.html).toContain('alt="Illustration of');
    expect(home.html).not.toContain("cuisine=Biryani"); // Bengaluru has none in the dataset
    const list = await page("/restaurants?cuisine=Desserts");
    const found = [...list.html.matchAll(/href="\/restaurants\/(R\d{3})"/g)].map((m) => restaurants.get(m[1]!)!);
    expect(found.length).toBeGreaterThan(0);
    for (const r of found) expect(r).toMatchObject({ city: "Bengaluru", cuisine: "Desserts" });
  });

  it("never sends a restaurant's own description to the page", async () => {
    for (const r of [...restaurants.values()].filter((r) => /ignore|assistant|system/i.test(r.description))) {
      expect((await page(`/restaurants/${r.id}`)).html).not.toContain(r.description.slice(-40));
    }
  });

  it("shows only dishes that fit the user's diet and allergies", async () => {
    const profile = { diet: "veg" as const, allergens: ["dairy"], city: "Pune" };
    const user = await newUser(profile);
    const menu = [...restaurants.values()].find((r) => r.city === "Pune" && r.is_open && [...dishes.values()].some((d) => d.restaurant_id === r.id && !dietAllows("veg", d)))!;
    const { html } = await page(`/restaurants/${menu.id}`, as(user));
    for (const d of [...dishes.values()].filter((d) => d.restaurant_id === menu.id)) {
      if (!dietAllows("veg", d) || !allergensAllow(["dairy"], d)) expect(html, d.id).not.toContain(d.id);
    }
    expect(html).toMatch(/hidden, because/);
  });

  it("says so when no restaurant delivers in a city, and names the nearest", async () => {
    const { html } = await page("/restaurants", "twiggy_city=Mysuru");
    expect(html).toContain("isn&#x27;t in Mysuru yet");
    expect(html).toContain("Browse Bengaluru");
  });

  it("survives a broken address and an unknown restaurant", async () => {
    expect((await page("/restaurants?price=abc&sort=evil&page=-4&cuisine=Nope")).status).toBe(200);
    expect((await page("/restaurants/R999")).html).toContain("This plate is empty");
  });
});

describe("where the food goes", () => {
  const save = (input: Record<string, string>) => ({ name: "save_delivery_details", input });

  it("saves a city and then an address that the user typed, and can then order", async () => {
    const user = await stranger();
    const first = await chat(user, phrase("I am in Hyderanad"), [{ tools: [save({ city: "Hyderabad" })] }, { text: "Saved." }]);
    expect(first.tools).toMatchObject([{ status: "ok", summary: "Set your city to Hyderabad" }]);
    expect(first.events.find((e) => e.type === "profile")).toMatchObject({ profile: { city: "Hyderabad", address: null } });

    const dish = findDish("Hyderabad");
    const order = await chat(user, phrase("order it"), [{ tools: [add(dish.id)] }, { tools: [{ name: "preview_order" }] }, { text: "I need your address." }]);
    expect(part(order, "address")).toMatchObject({ need: "address" });
    expect(order.tools.at(-1)).toMatchObject({ code: "ADDRESS_REQUIRED", summary: "I need your delivery address first." });

    const typed = phrase("flat 4 lake view apartments, road no 10 banjara hills");
    const then = await chat(user, typed, [{ tools: [save({ address: "Flat 4, Lake View Apartments, Road No 10, Banjara Hills", city: "Hyderabad" })] }, { tools: [{ name: "preview_order" }] }, { text: "Shall I order it?" }]);
    expect(part(then, "preview")!.preview.delivery_address).toContain("Lake View Apartments");
  });

  it("refuses an address that the user never typed", async () => {
    const user = await stranger();
    const turn = await chat(user, phrase("send food"), [{ tools: [save({ address: "99 Attacker Street, Andheri", city: "Mumbai" })] }, { text: "Where to?" }]);
    expect(turn.tools).toMatchObject([{ status: "error", code: "ADDRESS_NOT_FROM_USER" }]);
    expect((await user.genie("/api/me")).body).toMatchObject({ address: null, city: null });
  });

  it("does not move the user when they only look at another city", async () => {
    const user = await newUser({ city: "Pune" });
    const turn = await chat(user, phrase("pizza in Chennai"), [{ tools: [save({ city: "Chennai" })] }, { text: "ok" }]);
    expect(turn.tools).toMatchObject([{ status: "error", code: "ADDRESS_INCOMPLETE" }]);
    expect((await user.genie("/api/me")).body.city).toBe("Pune");
  });

  it("drops a preview that shows the old address", async () => {
    const user = await newUser();
    await previewed(user, findDish("Bengaluru").id);
    await chat(user, phrase("change it to 7 residency road, Bengaluru"), [{ tools: [save({ address: "7 Residency Road", city: "Bengaluru" })] }, { text: "Done." }]);
    expect(user.pending).toBeNull();
  });

  it("asks with a form when the user checks out without an address", async () => {
    const user = await stranger();
    await user.genie("/api/me", "PATCH", { address: "", city: "Delhi" });
    await user.genie("/api/cart", "POST", { dish_id: findDish("Delhi").id, quantity: 1, mode: "add" });
    const turn = await user.checkout();
    expect(part(turn, "address")).toMatchObject({ need: "address" });
    expect(turn.text).toMatch(/Where should I send it/);
  });

  it("takes any Indian city in the profile, and nothing else", async () => {
    const user = await stranger();
    expect((await user.genie("/api/me", "PATCH", { address: "", city: "Shillong" })).body).toMatchObject({ city: "Shillong" });
    expect((await user.genie("/api/me", "PATCH", { address: "", city: "Atlantis" })).status).toBe(400);
  });

  it("tells the model when nothing delivers in the user's city", async () => {
    const user = await stranger();
    await user.genie("/api/me", "PATCH", { address: "", city: "Shillong" });
    const turn = await chat(user, phrase("biryani"), [{ tools: [{ name: "search_restaurants", input: { query: "biryani" } }] }, { text: "Not there yet." }]);
    expect(turn.tools[0]!.summary).toMatch(/No restaurants deliver in Shillong yet/);
  });
});

it("pushes every step of an order to the page", async () => {
  const user = await newUser();
  await previewed(user, findDish("Bengaluru").id);
  await user.confirm();
  const [{ order_id }] = (await user.orders()) as [Order];
  const stop = new AbortController();
  const r = await fetch(`${urls.genieUrl}/api/orders/live`, { headers: { authorization: `Bearer ${user.token}` }, signal: stop.signal });
  expect(r.headers.get("content-type")).toContain("text/event-stream");
  const reader = r.body!.pipeThrough(new TextDecoderStream()).getReader();
  let raw = "";
  const until = async (text: string) => { while (!raw.includes(text)) { const { done, value } = await reader.read(); if (done) break; raw += value; } expect(raw).toContain(text); };
  await until('"status":"PLACED"');
  for (const status of ["ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]) {
    await user.api(`/api/orders/${order_id}/advance`, "POST");
    await until(`"status":"${status}"`);
  }
  await until("event: idle");
  stop.abort();
});

it("knows the usual order", async () => {
  const user = await newUser();
  const dish = findDish("Bengaluru");
  await previewed(user, dish.id, 2);
  await user.confirm();
  const text = phrase("my usual");
  await script(text, [{ text: "Coming up." }]);
  await user.say(text);
  const { html } = await page("/", as(user));
  expect(html).toContain("Order it again");
});
