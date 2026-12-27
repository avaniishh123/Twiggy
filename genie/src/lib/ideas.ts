export const WEATHER_IDEA = "What suits the weather right now?";

/** Suggestions for the time of day, in the user's own clock. The last one of each is Hinglish. */
export function cravings(hour: number): string[] {
  if (hour >= 5 && hour < 11) return ["A light South Indian breakfast", "Something filling under ₹200", "Garam nashta chahiye, jaldi se"];
  if (hour < 16 && hour >= 11) return ["A quick lunch, nothing fried", "Best-rated thali or biryani nearby", "Lunch ke liye kuch halka, 250 ke andar"];
  if (hour < 19 && hour >= 16) return ["Chaat for two under ₹400", "An evening snack in 30 minutes", "Chai ke saath kuch chatpata"];
  if (hour < 23 && hour >= 19) return ["Something spicy under ₹300 in 30 minutes", "Dinner for two under ₹700", "Aaj kuch teekha khana hai"];
  return ["What is still open right now?", "Something sweet, not too heavy", "Raat ki bhook, kya khula hai?"];
}
