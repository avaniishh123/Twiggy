"use client";
import { useRouter } from "next/navigation";
import type { City } from "@/lib/types";
import { browseCity } from "@/lib/city";
import { Button } from "./ui/button";

export function NotHereYet({ place }: { place: { city: City; nearest: City[] } }) {
  const router = useRouter();
  return (
    <section aria-label="Not in your city yet" className="rounded-2xl bg-marigold-soft p-6">
      <h2 className="text-2xl font-semibold">Twiggy isn&apos;t in {place.city.name} yet</h2>
      <p className="mt-1.5 max-w-xl">No restaurants deliver there so far. You can still look around in the nearest cities that have them.</p>
      <div className="mt-4 flex flex-wrap gap-2">
        {place.nearest.map((c) => <Button key={c.name} variant="outline" onClick={() => { browseCity(c.name); router.refresh(); }}>Browse {c.name}</Button>)}
      </div>
    </section>
  );
}

export function Unreachable() {
  const router = useRouter();
  return (
    <section className="rounded-2xl border bg-surface p-8 text-center">
      <h2 className="text-xl font-semibold">The restaurants aren&apos;t answering</h2>
      <p className="mt-1.5 text-subtle">Your cart and orders are safe. Give it a moment, then try again.</p>
      <Button className="mt-4" onClick={() => router.refresh()}>Try again</Button>
    </section>
  );
}
