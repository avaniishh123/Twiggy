import { Clock, Star } from "lucide-react";
import Link from "next/link";
import type { BrowseRestaurant } from "@/lib/types";
import { cn, rupees } from "@/lib/utils";
import { Cover } from "./dish-picture";
import { Tilt } from "./tilt";

export function RestaurantTile({ restaurant: r }: { restaurant: BrowseRestaurant }) {
  return (
    <Tilt className="tilt group relative overflow-hidden rounded-2xl border bg-surface focus-within:border-primary">
      <div className="relative">
        <Cover dishes={r.top_dishes} cuisine={r.cuisine} className={cn("aspect-[16/9]", !r.is_open && "opacity-60 grayscale-[.7]")} />
        {!r.is_open && <span className="absolute bottom-3 left-3 rounded-full bg-surface px-3 py-1 text-[13px] font-semibold">Closed now</span>}
      </div>
      <div className="p-4">
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-lg leading-snug font-semibold">
            <Link href={`/restaurants/${r.id}`} className="outline-none after:absolute after:inset-0">{r.name}</Link>
          </h3>
          <span className="mt-0.5 flex items-center gap-1 text-sm font-semibold text-marigold"><Star aria-hidden className="size-3.5 fill-current" /><span className="sr-only">Rated </span>{r.rating.toFixed(1)}</span>
        </div>
        <p className="text-sm text-subtle">{r.cuisine}</p>
        <p className="mt-2.5 flex items-center gap-4 text-sm">
          {r.eta_minutes !== null && <span className="flex items-center gap-1"><Clock aria-hidden className="size-3.5" />{r.eta_minutes} min</span>}
          <span>From {rupees(r.min_price)}</span>
        </p>
        <p className="mt-1 truncate text-[13px] text-subtle">{r.top_dishes.join(", ")}</p>
      </div>
    </Tilt>
  );
}
export const RestaurantGrid = ({ items }: { items: BrowseRestaurant[] }) => (
  <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{items.map((r) => <li key={r.id}><RestaurantTile restaurant={r} /></li>)}</ul>
);
export const GridSkeleton = ({ count = 6 }: { count?: number }) => (
  <div role="status" aria-label="Loading restaurants" className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
    {Array.from({ length: count }, (_, i) => (
      <div key={i} className="overflow-hidden rounded-2xl border bg-surface">
        <div className="aspect-[16/9] animate-pulse bg-muted" />
        <div className="space-y-3 p-4"><div className="h-5 w-2/3 animate-pulse rounded bg-muted" /><div className="h-4 w-1/3 animate-pulse rounded bg-muted" /></div>
      </div>
    ))}
  </div>
);
