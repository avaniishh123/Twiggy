"use client";
import { Flame, Search, Star } from "lucide-react";
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";
import { leaveForGenie } from "@/lib/handoff";
import type { BrowseDish } from "@/lib/types";
import { rupees, words } from "@/lib/utils";
import { AddButton } from "./add-button";
import { DishPicture } from "./dish-picture";
import { FriendsButton } from "./friends-button";
import { FoodMark } from "./marks";
import { Button } from "./ui/button";

export const allergenText = (a: string[] | null) => (a === null ? "Allergens not known" : a.length ? `Contains ${a.map(words).join(", ")}` : "No allergens recorded");

export function MenuList({ dishes, cuisine, open, restaurant, restaurantId, control }: { dishes: BrowseDish[]; cuisine: string; open: boolean; restaurant: string; restaurantId: string; control?: (dish: BrowseDish) => ReactNode }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const shown = dishes.filter((d) => d.name.toLowerCase().includes(text.trim().toLowerCase()));
  const groups = [...new Set(shown.map((d) => d.category))].map((c) => [c, shown.filter((d) => d.category === c)] as const);
  return (
    <>
      <div className="mt-8 flex flex-wrap items-center gap-3">
        <label className="relative min-w-60 flex-1">
          <Search aria-hidden className="absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-subtle" />
          <input value={text} onChange={(e) => setText(e.target.value)} aria-label="Search this menu" placeholder="Search this menu" className="h-10 w-full rounded-lg border bg-surface pr-3 pl-10 text-[15px] placeholder:text-subtle" />
        </label>
        {!control && <><Button variant="outline" onClick={() => { leaveForGenie({ kind: "message", text: `What should I order from ${restaurant}?` }); router.push("/genie"); }}>Let Genie choose</Button><FriendsButton restaurantId={restaurantId} /></>}
      </div>
      {groups.length === 0 && <p className="py-12 text-center text-subtle">{dishes.length === 0 ? "Nothing on this menu fits your diet and allergies." : `No dish here matches “${text}”.`}</p>}
      {groups.map(([category, list]) => (
        <section key={category} className="mt-8">
          <h2 className="mb-4 text-xl font-semibold">{category}</h2>
          <ul className="grid gap-4 md:grid-cols-2">
            {list.map((d) => (
              <li key={d.id} className="flex gap-4 rounded-2xl border bg-surface p-4 transition-colors hover:border-primary/50">
                <div className="min-w-0 flex-1">
                  <div className="flex gap-2"><FoodMark type={d.food_type} /><h3 className="leading-snug font-semibold">{d.name}</h3></div>
                  <p className="tabular mt-1 font-semibold">{rupees(d.price)}</p>
                  <p className="mt-1.5 flex flex-wrap items-center gap-x-3 text-sm">
                    {d.rating !== null && <span className="flex items-center gap-1 font-semibold text-marigold"><Star aria-hidden className="size-3.5 fill-current" /><span className="sr-only">Rated </span>{d.rating.toFixed(1)}</span>}
                    <span className="flex items-center" title={`Spice level ${d.spice_level} of 5`}><span className="sr-only">Spice level {d.spice_level} of 5</span>{Array.from({ length: d.spice_level }, (_, i) => <Flame key={i} aria-hidden className="size-3.5 text-chili" />)}</span>
                    {d.jain_friendly && <span className="text-subtle">Jain-friendly</span>}
                  </p>
                  <p className="mt-1.5 text-[13px] text-subtle">{allergenText(d.allergens)}</p>
                </div>
                <div className="flex w-26 shrink-0 flex-col items-center gap-2.5">
                  <DishPicture name={d.name} cuisine={cuisine} className="aspect-square w-full" />
                  {control ? control(d) : <AddButton dishId={d.id} name={d.name} price={d.price} disabled={!open} />}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
