import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { Filters } from "@/components/filters";
import { NotHereYet, Unreachable } from "@/components/place-notes";
import { RestaurantGrid } from "@/components/restaurant-card";
import { CUISINES } from "@/lib/types";
import { browseRestaurants } from "@/server/commerce";
import { foodFilters, getCuisines, getPlace, getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Restaurants" };
const PER_PAGE = 12;
const one = (v: unknown) => (Array.isArray(v) ? v[0] : v);
/** Anything odd in the address is ignored, so an old or broken link still shows restaurants. */
const Search = z.object({
  q: z.preprocess(one, z.string().trim().min(1).max(100)).optional().catch(undefined),
  cuisine: z.preprocess((v) => (v === undefined ? [] : [v].flat()), z.array(z.enum(CUISINES))).catch([]),
  veg: z.preprocess(one, z.literal("1")).optional().catch(undefined),
  open: z.preprocess(one, z.literal("1")).optional().catch(undefined),
  price: z.preprocess(one, z.coerce.number().int().min(1).max(100_000)).optional().catch(undefined),
  rating: z.preprocess(one, z.coerce.number().min(1).max(5)).optional().catch(undefined),
  eta: z.preprocess(one, z.coerce.number().int().min(5).max(180)).optional().catch(undefined),
  sort: z.preprocess(one, z.enum(["rating", "eta", "price"])).catch("rating"),
  page: z.preprocess(one, z.coerce.number().int().min(1).max(500)).catch(1),
});

export default async function Restaurants({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [raw, place, { profile }] = await Promise.all([searchParams, getPlace(), getViewer()]);
  const f = Search.parse(raw);
  const frame = "mx-auto max-w-7xl px-4 pt-8 sm:px-6";
  if (!place) return <div className={frame}><Unreachable /></div>;
  const { city } = place;
  if (!city.served) return <div className={frame}><NotHereYet place={place} /></div>;
  const cuisines = await getCuisines();
  const own = foodFilters(profile);
  const found = await browseRestaurants({
    ...own, diet: f.veg && own.diet !== "jain" ? "veg" : own.diet,
    q: f.q, city: city.name, cuisine: f.cuisine.map((c) => c.toLowerCase()), max_price: f.price, min_rating: f.rating, max_eta: f.eta,
    open_now: f.open ? true : undefined, lat: city.lat, lng: city.lng, sort: f.sort, page: f.page, page_size: PER_PAGE,
  }).catch(() => null);
  const pages = Math.ceil((found?.total ?? 0) / PER_PAGE);
  const pageLink = (page: number) => {
    const next = new URLSearchParams(Object.entries(raw).flatMap(([k, v]) => (v === undefined || k === "page" ? [] : [v].flat().map((x) => [k, x]))));
    next.set("page", String(page));
    return `/restaurants?${next}`;
  };
  return (
    <div className={frame}>
      <h1 className="text-3xl font-semibold">{f.q ? `“${f.q}” in ${city.name}` : `Restaurants in ${city.name}`}</h1>
      <p className="mt-1 text-subtle" role="status">
        {found && `${found.total} ${found.total === 1 ? "restaurant" : "restaurants"} with something for you`}
        {profile?.diet_preference && found && ", after your diet and allergies"}
      </p>
      <Filters key={JSON.stringify(raw)} current={f} cuisines={cuisines} vegOnly={own.diet === "veg" || own.diet === "jain"} />
      {!found ? <Unreachable /> : found.items.length > 0 ? <RestaurantGrid items={found.items} /> : (
        <div className="rounded-2xl border bg-surface p-10 text-center">
          <h2 className="text-xl font-semibold">Nothing matches all of that</h2>
          <p className="mt-1.5 text-subtle">Remove a filter, or describe what you want to Genie.</p>
          <div className="mt-4 flex justify-center gap-5 font-semibold text-primary"><Link href="/restaurants" className="hover:underline">Clear filters</Link><Link href="/genie" className="hover:underline">Ask Genie</Link></div>
        </div>
      )}
      {pages > 1 && (
        <nav aria-label="Pages" className="mt-8 flex items-center justify-center gap-6 font-semibold">
          {f.page > 1 && <Link href={pageLink(f.page - 1)} className="text-primary hover:underline">Previous</Link>}
          <span className="tabular text-sm font-normal text-subtle">Page {f.page} of {pages}</span>
          {f.page < pages && <Link href={pageLink(f.page + 1)} className="text-primary hover:underline">Next</Link>}
        </nav>
      )}
    </div>
  );
}
