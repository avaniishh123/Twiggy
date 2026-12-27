import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { searchCities } from "@/components/city-field";
import { dishImage } from "@/lib/food";
import { suits } from "@/lib/food-rules";
import { safeNext } from "@/lib/handoff";
import type { City } from "@/lib/types";
import { MarkerFilter } from "@/server/agent/cards";
import { amountsIn, readYes } from "@/server/agent/confirm";
import { findCity, typedByUser } from "@/server/agent/address";
import { friendlyFailure, friendlyRefusal } from "@/server/agent/friendly";
import { SYSTEM_PROMPT } from "@/server/agent/prompt";

describe("what counts as a confirmation", () => {
  it.each(["confirm", "Confirm!", "Confirm order", "yes, confirm", "Yes please place the order", "ok go ahead", "i confirm", "confirm ₹640", "yes order it for Rs. 640", "place my order now", "CONFIRMED"])("%s is explicit", (t) => {
    expect(readYes(t, 640)).toBe("explicit");
  });
  it.each(["yes", "Yes!", "yep please", "haan ji"])("%s is a plain yes", (t) => expect(readYes(t, 640)).toBe("plain"));
  it.each([
    "looks nice", "looks good", "interesting", "show me more", "ok", "sure", "great", "nice", "maybe", "confirm?", "should I confirm?",
    "yes but make it two", "don't confirm", "do not place the order", "no", "not yes", "confirm ₹900", "confirm 2", "yes 3", "confirm the address first",
    "what does confirm do", "I'll confirm later", "order it tomorrow", "yes yes no", "", "👍", "cancel", "confirm and add a lassi", "yes, what else is there",
  ])("%s is not a confirmation", (t) => expect(readYes(t, 640)).toBeNull());
});

describe("amounts in a message", () => {
  it.each([["under 2k", 2000], ["₹2,500 is fine", 2500], ["3 thousand", 3000], ["five or 5 hundred", 500], ["Rs 349.50", 349.5]] as const)("%s", (t, amount) => {
    expect(amountsIn(t)).toContain(amount);
  });
  it("finds none in words", () => expect(amountsIn("something cheap")).toEqual([]));
});

describe("card markers", () => {
  const run = (chunks: string[]) => {
    const f = new MarkerFilter();
    return { text: chunks.map((c) => f.push(c)).join("") + f.end(), ids: f.ids };
  };
  const full = "Try these. [[D0123]] [[R001]][[D0123]] Enjoy [this] one [";
  it("takes markers out, wherever the stream is cut", () => {
    for (let size = 1; size <= full.length; size++) {
      const chunks = full.match(new RegExp(`[\\s\\S]{1,${size}}`, "g"))!;
      expect(run(chunks)).toEqual({ text: "Try these. Enjoy [this] one [", ids: ["D0123", "R001"] });
    }
  });
  it("puts the name where a sentence would have a gap", () => {
    const text = "Get **Dal** [[D0001]] (₹90) from [[R001]], or tea from [[R002]] .\n[[D0001]]";
    for (let size = 1; size <= text.length; size++) {
      const f = new MarkerFilter((id) => ({ R001: "Spice Hut", D0001: "Dal" })[id]);
      const shown = text.match(new RegExp(`[\\s\\S]{1,${size}}`, "g"))!.map((c) => f.push(c)).join("") + f.end();
      expect(shown).toBe("Get **Dal** (₹90) from **Spice Hut**, or tea from .\n"); // R002 is unknown
    }
  });
  it("leaves other brackets alone", () => expect(run(["a [[b", "]] [[1]] c"]).text).toBe("a [[b]] [[1]] c"));
});

it("the system prompt never changes between users, so it can be cached", () => {
  expect(SYSTEM_PROMPT).not.toMatch(/\$\{|undefined|\d{4}-\d\d-\d\d/);
});

const cities = (JSON.parse(readFileSync("../data/cities.json", "utf8")) as City[]);

describe("an address from the chat", () => {
  const said = ["biryani please", "flat 12, green residncy, road no 5 banjara hils hyderanad 500034"];
  it("may have typing mistakes corrected", () => expect(typedByUser("Flat 12, Green Residency, Road No 5, Banjara Hills, Hyderabad 500034", said)).toBe(true));
  it.each(["Flat 13, Green Residency", "Flat 12, Blue Towers", "500035", ""])("%s was not typed", (a) => expect(typedByUser(a, said)).toBe(false));
  it("knows cities by older names", () => {
    expect(findCity("bangalore", cities)?.name).toBe("Bengaluru");
    expect(findCity("Atlantis", cities)).toBeUndefined();
  });
});

describe("the city search", () => {
  const first = (t: string) => searchCities(cities, t)[0]?.name;
  it.each([["hyd", "Hyderabad"], ["bombay", "Mumbai"], ["jaip", "Jaipur"], ["Port Bl", "Port Blair"]])("%s finds %s", (t, name) => expect([first(t), searchCities(cities, t)[0]?.aliases].flat()).toContain(name));
  it("finds every city by its own name, and by its state", () => {
    for (const c of cities) expect(searchCities(cities, c.name)[0]!.name, c.name).toBe(c.name);
    expect(searchCities(cities, "kerala").map((c) => c.state)).toContain("Kerala");
  });
  it("finds nothing for nonsense", () => expect(searchCities(cities, "zzzz")).toEqual([]));
});

describe("what the user reads when something fails", () => {
  const codes = ["AI_NOT_CONFIGURED", "AI_QUOTA_USED_UP", "AI_TIMEOUT", "TOOLS_UNAVAILABLE", "ADDRESS_REQUIRED", "VALIDATION_ERROR", "SOMETHING_NEW"];
  it.each(codes)("%s has no code or technical word in it", (code) => {
    for (const text of [friendlyFailure(code).message, friendlyRefusal({ code, message: "psycopg error at line 3" })]) {
      expect(text).not.toMatch(/[A-Z]{3,}_|error|exception|server|API|key|psycopg|tool/i);
      expect(text).toMatch(/[.!?]$/);
    }
  });
});

describe("small rules of the pages", () => {
  it.each([["/genie", "/genie"], ["/restaurants?q=a", "/restaurants?q=a"], ["//evil.example", "/"], ["/\\evil.example", "/"], ["https://evil.example", "/"], [undefined, "/"]])("next=%s goes to %s", (from, to) => expect(safeNext(from)).toBe(to));
  it("marks dishes that no longer fit", () => {
    const biryani = { food_type: "nonveg" as const, jain_friendly: false, allergens: ["dairy"] };
    expect(suits(biryani, null)).toBe(true);
    expect(suits(biryani, { diet: "veg", allergens: [], default_budget: null })).toBe(false);
    expect(suits(biryani, { diet: "nonveg", allergens: ["dairy"], default_budget: null })).toBe(false);
    expect(suits({ ...biryani, allergens: null }, { diet: "nonveg", allergens: ["egg"], default_budget: null })).toBe(false);
  });
  it("has a picture for every dish in the dataset", () => {
    for (const { name } of JSON.parse(readFileSync("../data/dishes.json", "utf8")) as { name: string }[]) {
      const src = dishImage(name);
      expect(src && existsSync(`public${src}`), name).toBe(true);
    }
  });
});
