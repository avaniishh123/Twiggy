"use client";
import { LoaderCircle, Search } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useState, useTransition } from "react";
import { cn } from "@/lib/utils";

interface Current { q?: string; cuisine: string[]; veg?: string; open?: string; price?: number; rating?: number; eta?: number; sort: string }
const pill = "h-9 rounded-full border bg-surface px-3.5 text-sm transition active:scale-[.97]";

/** Every choice goes into the address, so a search can be shared and the back button works. */
export function Filters({ current, cuisines, vegOnly }: { current: Current; cuisines: string[]; vegOnly: boolean }) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const [waiting, start] = useTransition();
  const [text, setText] = useState(current.q ?? "");
  const go = (change: (p: URLSearchParams) => void) => {
    const next = new URLSearchParams(params);
    next.delete("page");
    change(next);
    start(() => router.replace(`${path}?${next}`, { scroll: false }));
  };
  const set = (key: string, value: string | null) => go((p) => (value ? p.set(key, value) : p.delete(key)));
  const cuisine = (c: string) => go((p) => {
    const rest = current.cuisine.includes(c) ? current.cuisine.filter((x) => x !== c) : [...current.cuisine, c];
    p.delete("cuisine");
    rest.forEach((x) => p.append("cuisine", x));
  });
  const submit = (e: FormEvent) => { e.preventDefault(); set("q", text.trim() || null); };
  const choice = (label: string, key: "price" | "rating" | "eta" | "sort", options: [string, string][]) => (
    <select aria-label={label} value={String(current[key] ?? "")} onChange={(e) => set(key, e.target.value || null)} className={cn(pill, current[key] !== undefined && key !== "sort" && "border-primary bg-leaf font-semibold")}>
      {options.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
    </select>
  );
  const toggle = (label: string, on: boolean, onClick: () => void) => (
    <button key={label} type="button" aria-pressed={on} onClick={onClick} className={cn(pill, "shrink-0", on ? "border-primary bg-leaf font-semibold" : "hover:bg-muted")}>{label}</button>
  );
  return (
    <div className="mt-5 mb-8 space-y-3" aria-busy={waiting}>
      <form onSubmit={submit} role="search" className="relative max-w-xl">
        <Search aria-hidden className="absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-subtle" />
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={100} aria-label="Search restaurants and dishes" placeholder="Search restaurants and dishes" className="h-11 w-full rounded-xl border bg-surface pr-10 pl-10 placeholder:text-subtle" />
        {waiting && <LoaderCircle aria-label="Loading" className="absolute top-1/2 right-3.5 -mt-2 size-4 animate-spin text-primary" />}
      </form>
      <div role="group" aria-label="Cuisine" className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">{[...new Set([...cuisines, ...current.cuisine])].map((c) => toggle(c, current.cuisine.includes(c), () => cuisine(c)))}</div>
      <div role="group" aria-label="Other filters" className="flex flex-wrap gap-2">
        {!vegOnly && toggle("Vegetarian", current.veg === "1", () => set("veg", current.veg ? null : "1"))}
        {toggle("Open now", current.open === "1", () => set("open", current.open ? null : "1"))}
        {choice("Highest price for a dish", "price", [["", "Any price"], ["150", "Up to ₹150"], ["250", "Up to ₹250"], ["400", "Up to ₹400"]])}
        {choice("Lowest rating", "rating", [["", "Any rating"], ["3.5", "Rated 3.5 or more"], ["4", "Rated 4 or more"], ["4.5", "Rated 4.5 or more"]])}
        {choice("Longest delivery time", "eta", [["", "Any delivery time"], ["30", "Within 30 min"], ["45", "Within 45 min"], ["60", "Within 60 min"]])}
        {choice("Sort by", "sort", [["rating", "Best rated first"], ["eta", "Fastest first"], ["price", "Cheapest first"]])}
      </div>
    </div>
  );
}
