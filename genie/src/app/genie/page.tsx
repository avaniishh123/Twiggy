import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { GenieApp } from "@/components/genie-app";
import { Suspense } from "react";
import { WeatherFromBrowser } from "@/components/weather-from-browser";
import { getCities } from "@/server/commerce";
import { getViewer } from "@/server/viewer";
import { getWeather, keptWeather } from "@/server/weather";

export const metadata: Metadata = { title: "Genie" };

export default async function GeniePage() {
  const viewer = await getViewer();
  if (viewer.state === "out") redirect("/login?next=/genie");
  if (viewer.state === "down") {
    return (
      <main className="grid min-h-dvh place-items-center p-6 text-center">
        <div className="max-w-sm space-y-2">
          <h1 className="text-xl font-semibold">Twiggy isn&apos;t answering</h1>
          <p className="text-subtle">The ordering service can&apos;t be reached. Your cart and orders are safe.</p>
          <a href="/genie" className="inline-block pt-2 font-semibold text-primary underline underline-offset-4">Try again</a>
        </div>
      </main>
    );
  }
  return <><GenieApp /><Suspense><Weather home={viewer.profile?.city ?? null} /></Suspense></>;
}

/** Has the weather ready for a question about it. */
async function Weather({ home }: { home: string | null }) {
  const city = (await getCities().catch(() => [])).find((c) => c.name === home);
  if (!city || (await keptWeather())?.city === city.name || (await getWeather(city))) return null;
  return <WeatherFromBrowser city={city} />;
}
