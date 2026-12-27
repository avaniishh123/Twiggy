/** Pictures of dishes. scripts/draw-food.mjs draws them, so they carry no licence and load from this server. */
const PICTURES = new Set(["aloo-paratha", "bhel-puri", "butter-chicken", "chettinad-chicken", "chicken-kathi-roll", "chilli-paneer", "chocolate-brownie", "chole-bhature", "crab-masala", "dabeli", "dal-makhani", "egg-biryani", "egg-fried-rice", "fish-fry", "fruit-custard", "grilled-chicken-bowl", "gulab-jamun", "hyderabadi-chicken-biryani", "idli-sambar", "jeera-rice", "kadai-paneer", "kung-pao-chicken", "lemon-rice", "masala-dosa", "medu-vada", "millet-khichdi", "mutton-biryani", "mysore-masala-dosa", "paneer-biryani", "paneer-butter-masala", "paneer-tikka-salad", "pani-puri", "pav-bhaji", "peanut-chikki", "prawn-curry", "quinoa-salad", "rasmalai", "rava-upma", "rogan-josh", "schezwan-fried-rice", "sprouts-chaat", "vada-pav", "veg-dum-biryani", "veg-hakka-noodles", "veg-manchurian", "veg-thali-coastal"]);

/** "Masala Dosa (Large)" and "Masala Dosa" share one picture. */
export function dishImage(name: string): string | null {
  const slug = name.replace(/\s*\((?:Regular|Large|Special|Combo)\)\s*$/, "").toLowerCase().replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "");
  return PICTURES.has(slug) ? `/food/${slug}.svg` : null;
}

/** Each cuisine has a colour for the cloth under its dishes, and one dish that stands for it. */
export const CUISINE_LOOK: Record<string, { cloth: string; dish: string; line: string }> = {
  Biryani: { cloth: "#d98a1f", dish: "Veg Dum Biryani", line: "Slow-cooked, sealed with dough" },
  "North Indian": { cloth: "#c2492a", dish: "Paneer Butter Masala", line: "Gravies, breads and tandoor" },
  "South Indian": { cloth: "#3f8f4f", dish: "Masala Dosa", line: "Dosa, idli, vada" },
  Chinese: { cloth: "#b8323f", dish: "Veg Hakka Noodles", line: "Wok-tossed, Indian style" },
  "Street Food": { cloth: "#e0a51b", dish: "Pani Puri", line: "Chaat, rolls and pav" },
  Seafood: { cloth: "#2b7f95", dish: "Prawn Curry", line: "Coastal curries and fries" },
  Healthy: { cloth: "#6fa03a", dish: "Quinoa Salad", line: "Bowls, salads and sprouts" },
  Desserts: { cloth: "#b0588a", dish: "Gulab Jamun", line: "Something sweet to finish" },
};
export const lookOf = (cuisine: string) => CUISINE_LOOK[cuisine] ?? { cloth: "#7a8a7e", dish: "Veg Thali Coastal", line: "" };
