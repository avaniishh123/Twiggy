import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { TwiggyMark } from "@/components/marks";
import { Welcome } from "@/components/welcome";
import { safeNext } from "@/lib/handoff";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Set up your account" };

export default async function WelcomePage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const [{ next }, viewer] = await Promise.all([searchParams, getViewer()]);
  if (!viewer.profile) redirect("/login?next=/welcome");
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-xl flex-col px-5 py-8 sm:py-14">
      <p className="mb-10 flex items-center gap-2.5 font-display text-xl font-bold"><TwiggyMark /> Twiggy</p>
      <Welcome profile={viewer.profile} next={safeNext([next].flat()[0])} />
    </main>
  );
}
