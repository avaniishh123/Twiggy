"use client";
import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { type CSSProperties, type FormEvent, useEffect, useState } from "react";
import { dishImage } from "@/lib/food";
import { leaveForGenie } from "@/lib/handoff";
import { cravings } from "@/lib/ideas";
import { GenieMark } from "./marks";
import { Tilt } from "./tilt";

/** x and y are percent of the table, z is height above it. Everything here is vegetarian, so it suits every visitor. */
const TABLE = [
  { name: "Masala Dosa", x: 50, y: 49, w: 50, z: 40, t: 8, d: 0 },
  { name: "Paneer Butter Masala", x: 20, y: 24, w: 32, z: 110, t: 7, d: -2 },
  { name: "Pani Puri", x: 81, y: 21, w: 31, z: 80, t: 9, d: -4 },
  { name: "Veg Dum Biryani", x: 77, y: 75, w: 34, z: 130, t: 7.5, d: -1 },
  { name: "Gulab Jamun", x: 19, y: 79, w: 29, z: 165, t: 6.5, d: -3 },
];

export function Hero({ city, served }: { city: string; served: boolean }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [ideas, setIdeas] = useState<string[]>([]);
  useEffect(() => setIdeas(cravings(new Date().getHours()).slice(0, 3)), []);
  const ask = (request: string) => {
    leaveForGenie({ kind: "message", text: request });
    router.push("/genie");
  };
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const q = text.trim();
    const toGenie = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value === "genie";
    if (toGenie && q) ask(q);
    else if (toGenie) router.push("/genie");
    else router.push(q ? `/restaurants?q=${encodeURIComponent(q.slice(0, 100))}` : "/restaurants");
  };
  return (
    <Tilt className="relative overflow-hidden bg-hero text-hero-text">
      <svg aria-hidden viewBox="0 0 900 700" className="parallax pointer-events-none absolute -top-24 right-[-14rem] h-[135%] text-hero-soft max-lg:opacity-60" style={{ "--sink": "120px" } as CSSProperties}>
        <path d="M70 640C40 300 330 30 880 40 860 420 560 690 70 640Z" fill="currentColor" />
        <path d="M70 640C300 420 540 220 880 40" stroke="var(--hero)" strokeWidth="7" fill="none" />
        <path d="M151 564q4 -58 39 -122M151 564q58 6 129 -17M233 490q4 -71 47 -149M233 490q71 8 157 -20M318 417q4 -84 56 -176M318 417q84 9 186 -24M406 346q4 -84 56 -176M406 346q84 9 186 -24M499 277q4 -71 47 -149M499 277q71 8 157 -20M597 209q4 -58 39 -122M597 209q58 6 129 -17M700 143q4 -45 30 -95M700 143q45 5 100 -13" stroke="var(--hero)" strokeWidth="2.500" fill="none" opacity=".6" />
      </svg>
      <div className="relative mx-auto grid max-w-7xl items-center gap-6 px-4 pt-12 pb-10 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:pt-16 lg:pb-16">
        <div>
          <h1 className="max-w-xl text-[2.75rem] leading-[1.02] font-bold text-balance sm:text-6xl">Say what you crave. Dinner, <span className="text-hero-accent">granted.</span></h1>
          <p className="mt-5 max-w-md text-lg text-hero-subtle">
            {served ? `Restaurants across ${city}. ` : ""}Set your diet and allergies once, and only dishes that fit show up.
          </p>
          <form onSubmit={submit} role="search" className="mt-8 max-w-xl rounded-2xl bg-surface p-2 text-foreground shadow-xl">
            <label className="flex items-center gap-3 px-3">
              <Search aria-hidden className="size-5 shrink-0 text-subtle" />
              <span className="sr-only">Search restaurants and dishes, or describe what you want</span>
              <input value={text} onChange={(e) => setText(e.target.value)} maxLength={500} placeholder="Dosa, biryani, or “something spicy under ₹300”" className="h-12 w-full min-w-0 bg-transparent text-base outline-none placeholder:text-subtle" />
            </label>
            <div className="mt-1 grid grid-cols-2 gap-2">
              <button type="submit" value="search" className="h-11 rounded-xl bg-muted font-semibold transition active:scale-[.98] hover:brightness-95 dark:hover:brightness-125">Search</button>
              <button type="submit" value="genie" className="flex h-11 items-center justify-center gap-2 rounded-xl bg-primary font-semibold text-on-primary transition hover:bg-primary-hover active:scale-[.98]"><GenieMark className="size-6" /> Ask Genie</button>
            </div>
          </form>
          <ul className="mt-5 flex min-h-20 flex-wrap content-start gap-2 text-sm" aria-label="Ideas for right now">
            {ideas.map((idea) => <li key={idea} className="page-in"><button type="button" onClick={() => ask(idea)} className="rounded-full border border-hero-subtle/40 px-3.5 py-1.5 text-left text-hero-text transition hover:border-hero-accent hover:text-hero-accent active:scale-[.97]">{idea}</button></li>)}
          </ul>
        </div>
        <div aria-hidden className="stage relative mx-auto aspect-square w-full max-w-[21rem] sm:max-w-md lg:max-w-none">
          <div className="table-top">
            {TABLE.map((d, i) => (
              <div key={d.name} className="dish" style={{ left: `${d.x}%`, top: `${d.y}%`, width: `${d.w}%`, "--z": `${d.z}px`, "--t": `${d.t}s`, "--d": `${d.d}s` } as CSSProperties}>
                <img src={dishImage(d.name)!} alt="" width={400} height={400} fetchPriority={i === 0 ? "high" : undefined} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </Tilt>
  );
}
