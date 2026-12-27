import { beforeAll, describe, expect, it } from "vitest";
import type { Group } from "../src/lib/types";
import { GenieUser } from "../testing/client";
import { urls } from "./helpers";

describe("group orders", () => {
  let host: GenieUser, friend: GenieUser, path: string, dish: { id: string; price: number }, restaurant: string;
  beforeAll(async () => {
    host = await GenieUser.create(urls);
    friend = await GenieUser.create(urls, { diet: "veg" });
    const list = (await host.api("/api/restaurants?city=Bengaluru&open_now=true&page_size=1")).body as { items: { id: string }[] };
    restaurant = list.items[0]!.id;
    const started = await host.genie("/api/groups", "POST", { restaurant_id: restaurant });
    expect(started.status).toBe(201);
    const code = (started.body as Group).code;
    path = `/api/groups/${code}`;
    dish = ((await friend.api(`${path}/menu`)).body as { items: { id: string; price: number }[] }).items[0]!;
  });

  it("collects dishes, fills the host's cart and leaves the order to the preview", async () => {
    const picked = (await friend.genie(path, "POST", { action: "pick", dish_id: dish.id, quantity: 2 })).body as Group;
    expect(picked.people.find((p) => p.is_you)?.picks).toMatchObject([{ dish_id: dish.id, quantity: 2 }]);
    expect((await friend.genie(path, "POST", { action: "close", total: picked.total })).status).toBe(403);
    expect((await host.genie(path, "POST", { action: "close", total: picked.total + 1 })).status).toBe(409);
    expect((await host.genie(path, "POST", { action: "close", total: picked.total })).status).toBe(200);
    expect((await host.cart()).items).toMatchObject([{ dish_id: dish.id, quantity: 2 }]);
    expect(await host.orders()).toEqual([]);
    await host.checkout();
    expect(host.pending).toBeTruthy();
    await host.confirm();
    expect(await host.orders()).toHaveLength(1);
    expect(((await friend.genie(path)).body as Group).order_status).toBe("PLACED");
  });

  it("refuses strangers, unknown links and wrong requests", async () => {
    expect((await fetch(urls.genieUrl + path)).status).toBe(401);
    expect((await host.genie("/api/groups/made-up")).status).toBe(404);
    expect((await host.genie(path, "POST", { action: "pick", dish_id: "x", quantity: 1 })).status).toBeGreaterThanOrEqual(400);
    const cross = await fetch(urls.genieUrl + path, { method: "POST", headers: { authorization: `Bearer ${host.token}`, "content-type": "application/json", "sec-fetch-site": "cross-site" }, body: JSON.stringify({ action: "reopen" }) });
    expect(cross.status).toBe(403);
  });

  it("sends someone without an account to sign in, and back to the group", async () => {
    const page = await fetch(`${urls.genieUrl}/group/abc`, { redirect: "manual" });
    expect(page.headers.get("location")).toBe("/login?next=%2Fgroup%2Fabc");
  });

  it("shows the page to a friend", async () => {
    const code = path.split("/").pop()!;
    const page = await fetch(`${urls.genieUrl}/group/${code}`, { headers: { authorization: `Bearer ${friend.token}` } });
    expect(page.status).toBe(200);
  });
});
