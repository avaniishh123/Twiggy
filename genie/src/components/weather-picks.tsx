"use client";
import { CloudRain, CloudSun, Snowflake, Sun } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { leaveForGenie } from "@/lib/handoff";
import { Button } from "@/components/ui/button";
import { DishPicture } from "./dish-picture";
import { GenieMark } from "./marks";

const LOOK = {
  rain: { Icon: CloudRain, title: "Rainy-day cravings" },
  cold: { Icon: Snowflake, title: "Something to warm you up" },
  hot: { Icon: Sun, title: "Light food for the heat" },
  mild: { Icon: CloudSun, title: "Pleasant out, good for these" },
};

export function WeatherPicks({ mood, city, temperature, sky, dishes }: { mood: keyof typeof LOOK; city: string; temperature: number; sky: string; dishes: string[] }) {
  const router = useRouter();
  const { Icon, title } = LOOK[mood];
  const ask = () => {
    leaveForGenie({ kind: "message", text: `What suits the weather in ${city} right now?` });
    router.push("/genie");
  };
  return (
    <section aria-labelledby="weather" className="page-in rounded-3xl border bg-surface p-5 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="flex items-center gap-2 text-sm font-medium text-subtle"><Icon aria-hidden className="size-5 text-primary" /> {temperature}°C and {sky} in {city}</p>
          <h2 id="weather" className="mt-1 text-2xl font-semibold sm:text-3xl">{title}</h2>
        </div>
        <Button variant="outline" onClick={ask}><GenieMark className="size-6" /> Ask Genie</Button>
      </div>
      <ul className="mt-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {dishes.map((name) => (
          <li key={name}>
            <Link href={`/restaurants?q=${encodeURIComponent(name)}`} className="group flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
              <DishPicture name={name} className="size-24 transition duration-300 group-hover:-translate-y-1 group-active:scale-95" />
              <span className="font-semibold group-hover:underline">{name}</span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-xs text-subtle">Weather by <a href="https://open-meteo.com/" className="underline underline-offset-2" target="_blank" rel="noreferrer">Open-Meteo.com</a></p>
    </section>
  );
}
