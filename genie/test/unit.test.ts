import { describe, expect, it } from "vitest";
import { MarkerFilter } from "@/server/agent/cards";
import { amountsIn, readYes } from "@/server/agent/confirm";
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
