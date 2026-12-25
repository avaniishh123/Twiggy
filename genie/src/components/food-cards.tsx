"use client";
import { Clock, Flame, Plus, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Card, DishCard, RestaurantCard } from "@/lib/types";
import { rupees, words } from "@/lib/utils";
import { FoodMark } from "./marks";
import type { Genie } from "./use-genie";

export const FoodCards = ({ cards, genie }: { cards: Card[]; genie: Genie }) => (
  <ul className="grid gap-3 sm:grid-cols-2">
    {cards.map((c) => (
      <li key={c.kind === "dish" ? c.dish_id : c.restaurant_id} className="flex flex-col rounded-xl border bg-surface p-4">
        {c.kind === "dish" ? <Dish dish={c} genie={genie} /> : <Restaurant restaurant={c} genie={genie} />}
      </li>
    ))}
  </ul>
);

const Rating = ({ value }: { value: number }) => (
  <span className="flex items-center gap-1 font-semibold text-marigold"><Star aria-hidden className="size-3.5 fill-current" /><span className="sr-only">Rated </span>{value.toFixed(1)}</span>
);
const Eta = ({ minutes }: { minutes: number }) => <span className="flex items-center gap-1"><Clock aria-hidden className="size-3.5" />{minutes} min</span>;

function Dish({ dish, genie }: { dish: DishCard; genie: Genie }) {
  const allergens = dish.allergens === null ? "Allergens not known" : dish.allergens.length ? `Contains ${dish.allergens.map(words).join(", ")}` : "No allergens recorded";
  return (
    <>
      <div className="flex gap-2">
        <FoodMark type={dish.dietary_classification} />
        <div className="min-w-0">
          <h3 className="leading-snug font-semibold">{dish.name}</h3>
          <p className="text-sm text-subtle">{dish.restaurant_name}</p>
        </div>
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-sm">
        {dish.rating !== null && <Rating value={dish.rating} />}
        {dish.delivery_eta_minutes !== null && <Eta minutes={dish.delivery_eta_minutes} />}
        <span className="flex items-center" title={`Spice level ${dish.spice_level} of 5`}>
          <span className="sr-only">Spice level {dish.spice_level} of 5</span>
          {dish.spice_level === 0 ? <span aria-hidden>Not spicy</span> : Array.from({ length: dish.spice_level }, (_, i) => <Flame key={i} aria-hidden className="size-3.5 text-chili" />)}
        </span>
        {dish.jain_friendly && <span>Jain-friendly</span>}
      </div>
      <p className="mt-1.5 mb-3 text-[13px] text-subtle">{allergens}</p>
      <div className="mt-auto flex items-center justify-between">
        <span className="tabular text-lg font-semibold">{rupees(dish.price)}</span>
        <Button size="sm" variant="outline" disabled={genie.cartBusy || genie.streaming} aria-label={`Add ${dish.name} to cart`} onClick={() => void genie.changeCart(dish.dish_id, 1, "add")}><Plus /> Add</Button>
      </div>
    </>
  );
}

function Restaurant({ restaurant: r, genie }: { restaurant: RestaurantCard; genie: Genie }) {
  return (
    <>
      <h3 className="leading-snug font-semibold">{r.name}</h3>
      <p className="text-sm text-subtle">{r.cuisine} in {r.city}</p>
      <div className="mt-2.5 mb-3 flex items-center gap-3.5 text-sm">
        <Rating value={r.rating} />
        {r.delivery_eta_minutes !== null && <Eta minutes={r.delivery_eta_minutes} />}
        <span>{r.matching_dish_count} {r.matching_dish_count === 1 ? "match" : "matches"}</span>
      </div>
      <Button size="sm" variant="outline" className="mt-auto w-fit" disabled={genie.streaming} onClick={() => void genie.send({ kind: "message", text: `Show me what's good at ${r.name}` })}>See dishes</Button>
    </>
  );
}
