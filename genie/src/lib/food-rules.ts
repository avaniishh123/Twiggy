import type { Profile } from "./types";

interface Food { food_type: "veg" | "egg" | "nonveg"; jain_friendly: boolean; allergens: string[] | null }

/** Only for what the page shows. The Commerce API makes the same check on every cart and order. */
export function suits(food: Food, preference: Profile["diet_preference"]): boolean {
  if (!preference) return true;
  const { diet, allergens } = preference;
  const allowed = diet === "nonveg" || (diet === "jain" ? food.jain_friendly : food.food_type === "veg" || (diet === "eggetarian" && food.food_type === "egg"));
  const safe = allergens.length === 0 || (food.allergens !== null && !food.allergens.some((a) => allergens.includes(a)));
  return allowed && safe;
}
