import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { AddButton } from "@/components/add-button";
import { DishPicture } from "@/components/dish-picture";
import { Hero } from "@/components/hero";
import { NotHereYet, Unreachable } from "@/components/place-notes";
import { GridSkeleton, RestaurantGrid } from "@/components/restaurant-card";
import { CUISINE_LOOK } from "@/lib/food";
import { WeatherPicks } from "@/components/weather-picks";
import { WeatherFromBrowser } from "@/components/weather-from-browser";
import { rupees } from "@/lib/utils";
import { browseRestaurants, getUsuals } from "@/server/commerce";
import { foodFilters, getCuisines, getPlace, getViewer } from "@/server/viewer";
import { getWeather, keptWeather, WEATHER_DISHES } from "@/server/weather";

export default async function Home() {
  const [place, viewer, cuisines] = await Promise.all([getPlace(), getViewer(), getCuisines()]);
  const vegOnly = ["veg", "jain"].includes(viewer.profile?.diet_preference?.diet ?? "");
  return (
    <>
      <Hero city={place?.city.name ?? "India"} served={place?.city.served ?? false} />
      <div className="mx-auto max-w-7xl space-y-16 px-4 pt-12 sm:px-6">
        {place && !place.city.served && <NotHereYet place={place} />}
        {cuisines.length > 0 && <section aria-labelledby="cuisines">
          <h2 id="cuisines" className="text-2xl font-semibold sm:text-3xl">Start with a cuisine</h2>
          <ul className="-mx-4 mt-5 flex snap-x gap-4 overflow-x-auto px-4 pb-3 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:gap-x-8 sm:px-0">
            {cuisines.map((c) => (
              <li key={c} className="w-28 shrink-0 snap-start sm:w-32">
                <Link href={`/restaurants?cuisine=${encodeURIComponent(c)}`} className="group block text-center">
                  <DishPicture name={vegOnly && c === "Seafood" ? "Veg Thali Coastal" : CUISINE_LOOK[c]!.dish} cuisine={c} className="aspect-square w-full rounded-full transition duration-300 group-hover:-translate-y-1 group-hover:rotate-6 group-active:scale-95" />
                  <span className="mt-2.5 block text-[15px] font-semibold">{c}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>}
        {viewer.state === "in" && <Suspense><Again token={viewer.token} /></Suspense>}
        {place?.city.served && <Suspense><ForTheWeather /></Suspense>}
        {place?.city.served && (
          <section aria-labelledby="featured">
            <div className="mb-5 flex items-end justify-between gap-4">
              <h2 id="featured" className="text-2xl font-semibold sm:text-3xl">Top rated in {place.city.name}</h2>
              <Link href="/restaurants" className="flex shrink-0 items-center gap-1.5 pb-1 font-semibold text-primary hover:underline">See all <ArrowRight className="size-4" /></Link>
            </div>
            <Suspense fallback={<GridSkeleton />}><Featured /></Suspense>
          </section>
        )}
        {!place && <Unreachable />}
        <section aria-labelledby="genie" className="grid items-center gap-8 rounded-3xl bg-leaf p-6 sm:p-10 lg:grid-cols-2">
          <div>
            <h2 id="genie" className="text-3xl font-semibold text-balance">Genie does the looking. You say yes.</h2>
            <p className="mt-3 max-w-md text-subtle">Talk to it the way you would to a friend with the menu open. It fills your cart, shows the full bill, and waits.</p>
            <Link href="/genie" className="mt-6 inline-flex h-11 items-center gap-2 rounded-xl bg-primary px-5 font-semibold text-on-primary transition hover:bg-primary-hover active:scale-[.97]">Talk to Genie <ArrowRight className="size-4" /></Link>
          </div>
          <ul aria-label="An example conversation" className="space-y-3 text-[15px] [&>li]:w-fit [&>li]:max-w-[85%] [&>li]:rounded-2xl [&>li]:px-4 [&>li]:py-2.5">
            <li className="ml-auto rounded-br-md! bg-primary text-on-primary">Something spicy under ₹300, no peanuts</li>
            <li className="rounded-bl-md! bg-surface">Here are three. The kadai paneer is the spiciest and arrives first.</li>
            <li className="ml-auto rounded-br-md! bg-primary text-on-primary">Make it two</li>
            <li className="rounded-bl-md! bg-surface">Done. Here is your bill. Shall I order it?</li>
          </ul>
        </section>
      </div>
    </>
  );
}

/** Only dishes that a restaurant in this city really has for this user. */
async function ForTheWeather() {
  const [place, { profile }] = await Promise.all([getPlace(), getViewer()]);
  const { name: city } = place!.city;
  const kept = await keptWeather();
  const weather = kept?.city === city ? kept.weather : await getWeather(place!.city);
  if (!weather) return <WeatherFromBrowser key={city} city={place!.city} />;
  const found = await Promise.all(WEATHER_DISHES[weather.mood].map(async (dish) => {
    const r = await browseRestaurants({ ...foodFilters(profile), city, q: dish, page_size: 1 }).catch(() => null);
    return r?.items.length ? dish : null;
  }));
  const dishes = found.filter((d) => d !== null).slice(0, 4);
  return dishes.length > 0 ? <WeatherPicks mood={weather.mood} city={city} temperature={weather.temperature} sky={weather.sky} dishes={dishes} /> : null;
}

async function Featured() {
  const [place, { profile }] = await Promise.all([getPlace(), getViewer()]);
  const { name, lat, lng } = place!.city;
  const query = { ...foodFilters(profile), city: name, lat, lng, page_size: 6 };
  const open = await browseRestaurants({ ...query, open_now: true }).catch(() => null);
  if (!open) return <Unreachable />;
  if (open.items.length > 0) return <RestaurantGrid items={open.items} />;
  const all = await browseRestaurants(query).catch(() => null);
  return (
    <>
      <p className="mb-4 rounded-xl bg-marigold-soft px-4 py-3 text-sm">Every restaurant here is closed right now. You can look around, and order when they open.</p>
      <RestaurantGrid items={all?.items ?? []} />
    </>
  );
}

async function Again({ token }: { token: string }) {
  const usuals = await getUsuals(token).catch(() => []);
  if (usuals.length === 0) return null;
  return (
    <section aria-labelledby="again">
      <h2 id="again" className="text-2xl font-semibold sm:text-3xl">Order it again</h2>
      <ul className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {usuals.slice(0, 4).map((u) => (
          <li key={u.dish_id} className="flex items-center gap-3 rounded-2xl border bg-surface p-3">
            <DishPicture name={u.name} className="size-20" />
            <div className="min-w-0">
              <p className="truncate font-semibold">{u.name}</p>
              <p className="truncate text-[13px] text-subtle">{u.restaurant_name} · {rupees(u.price)}</p>
              <div className="mt-1.5"><AddButton dishId={u.dish_id} name={u.name} price={u.price} quantity={u.usual_quantity} /></div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
