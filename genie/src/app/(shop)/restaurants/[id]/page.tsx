import { Clock, EyeOff, Star } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Cover } from "@/components/dish-picture";
import { MenuList } from "@/components/menu-list";
import { Unreachable } from "@/components/place-notes";
import { GenieError } from "@/server/errors";
import { browseMenu } from "@/server/commerce";
import { foodFilters, getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Menu" };
const hour = (time: string) => new Date(`2000-01-01T${time}`).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

export default async function Menu({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, { profile }] = await Promise.all([params, getViewer()]);
  let menu;
  try {
    menu = await browseMenu(id, foodFilters(profile));
  } catch (error) {
    if (error instanceof GenieError && (error.status === 404 || error.status === 422)) notFound();
    return <div className="mx-auto max-w-5xl px-4 pt-8 sm:px-6"><Unreachable /></div>;
  }
  const { restaurant: r, dishes, hidden } = menu;
  const best = [...dishes].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0)).map((d) => d.name);
  const hours = r.opening_hours[0];
  return (
    <div className="mx-auto max-w-5xl px-4 pt-6 sm:px-6">
      <section className="grid overflow-hidden rounded-3xl border bg-surface sm:grid-cols-[1.2fr_1fr]">
        <div className="p-6 sm:p-8">
          <h1 className="text-3xl font-bold sm:text-4xl">{r.name}</h1>
          <p className="mt-1.5 text-subtle">{r.cuisine} in {r.city}</p>
          <p className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-[15px]">
            <span className="flex items-center gap-1.5 font-semibold text-marigold"><Star aria-hidden className="size-4 fill-current" /><span className="sr-only">Rated </span>{r.rating.toFixed(1)}</span>
            <span className={r.is_open ? "font-semibold text-primary" : "font-semibold text-chili"}>{r.is_open ? "Open now" : "Closed now"}</span>
            {hours && <span className="flex items-center gap-1.5 text-subtle"><Clock aria-hidden className="size-4" />{hours.opens_at === hours.closes_at ? "All day and night" : `${hour(hours.opens_at)} to ${hour(hours.closes_at)}`}</span>}
          </p>
        </div>
        <Cover dishes={best} cuisine={r.cuisine} className="min-h-44" />
      </section>
      {!r.is_open && <p className="mt-4 rounded-xl bg-marigold-soft px-4 py-3 text-sm">This restaurant can&apos;t take orders until it opens. You can still read the menu.</p>}
      {hidden > 0 && <p className="mt-4 flex items-center gap-2 text-sm text-subtle"><EyeOff aria-hidden className="size-4" />{hidden} {hidden === 1 ? "dish is" : "dishes are"} hidden, because {hidden === 1 ? "it doesn't" : "they don't"} fit your diet or allergies.</p>}
      <MenuList dishes={dishes} cuisine={r.cuisine} open={r.is_open} restaurant={r.name} restaurantId={r.id} />
    </div>
  );
}
