import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { GenieApp } from "@/components/genie-app";
import { getViewer } from "@/server/viewer";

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
  return <GenieApp />;
}
