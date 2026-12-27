const KEY = "twiggy_city";
/** The city to look around in. It does not change where food is delivered. */
export function browseCity(city: string) {
  document.cookie = `${KEY}=${encodeURIComponent(city)}; path=/; max-age=31536000; samesite=lax`;
}
/** A new home city wins over the city that was picked for looking around. */
export function forgetBrowseCity() {
  document.cookie = `${KEY}=; path=/; max-age=0; samesite=lax`;
}
