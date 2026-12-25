/**
 * Decides whether a message is an explicit yes. This is plain code on purpose: a language model never
 * decides that an order was confirmed. A message counts only when the WHOLE message is a yes, so
 * "looks nice", "yes but make it two" and "confirm?" do not.
 */
const YES = "(?:yes|yeah|yep|yup|haan|ha|ji)";
const FILLER = "(?:please|now|thanks|thank you|genie)";
const ACT =
  "(?:i )?(?:confirm(?:ed)?(?: (?:it|this|order|the order|my order|this order))?" +
  "|approved?(?: (?:it|this|the order|this order))?" +
  "|place (?:it|the order|my order|this order)|order (?:it|this)|go ahead(?: and (?:order|place) it)?" +
  "|proceed|do it|kar do|order kar do)";
const PLAIN_YES = new RegExp(`^(?:${YES} )*${YES}(?: ${FILLER})*$`);
const EXPLICIT = new RegExp(`^(?:(?:${YES}|ok|okay|sure|great|perfect|please) )*${ACT}(?: ${FILLER})*$`);

export type Yes = "explicit" | "plain" | null;

export function readYes(message: string, total: number): Yes {
  if (message.includes("?")) return null;
  let text = message.toLowerCase().replace(/(\d),(?=\d)/g, "$1");
  // "confirm ₹2640": an amount is fine when it is exactly the amount that was shown.
  const amounts = text.match(/\d+(?:\.\d+)?/g) ?? [];
  if (amounts.some((a) => Math.abs(Number(a) - total) >= 0.005)) return null;
  text = text
    .replace(/(?:for |of )?(?:₹|rs\.?|inr)?\s*\d+(?:\.\d+)?(?:\s*(?:rupees|rs))?/g, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (EXPLICIT.test(text)) return "explicit";
  return PLAIN_YES.test(text) ? "plain" : null;
}

const NUMBER = /(\d[\d,]*(?:\.\d+)?)\s*(k\b|thousand\b|hundred\b)?/gi;

/** Every amount named in a text, so "2k", "₹2,000" and "2 thousand" all give 2000. */
export function amountsIn(text: string): number[] {
  return [...text.matchAll(NUMBER)].map((m) => {
    const unit = m[2]?.toLowerCase();
    const factor = unit === "hundred" ? 100 : unit ? 1000 : 1;
    return Number(m[1]!.replaceAll(",", "")) * factor;
  });
}
