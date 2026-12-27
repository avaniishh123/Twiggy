"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { api } from "@/lib/api";

/** Asks for the weather from here when the server got no answer, then lets the page use it. */
export function WeatherFromBrowser({ city: { name, lat, lng } }: { city: { name: string; lat: number; lng: number } }) {
  const router = useRouter();
  useEffect(() => {
    const stop = new AbortController();
    void (async () => {
      try {
        const query = new URLSearchParams({ latitude: String(lat), longitude: String(lng), current: "temperature_2m,apparent_temperature,precipitation,weather_code" });
        const answer = await fetch(`https://api.open-meteo.com/v1/forecast?${query}`, { signal: stop.signal, credentials: "omit", referrerPolicy: "no-referrer" });
        if (!answer.ok) return;
        await api("/api/weather", "POST", { city: name, current: ((await answer.json()) as { current: unknown }).current });
        if (!stop.signal.aborted) router.refresh();
      } catch {
        // The page works without it.
      }
    })();
    return () => stop.abort();
  }, [name, lat, lng, router]);
  return null;
}
