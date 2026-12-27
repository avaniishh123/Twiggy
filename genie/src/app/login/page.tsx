import Link from "next/link";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/login-form";
import { TwiggyMark } from "@/components/marks";
import { safeNext } from "@/lib/handoff";
import { getConfig } from "@/server/config";
import { getViewer } from "@/server/viewer";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const next = safeNext([(await searchParams).next].flat()[0]);
  if ((await getViewer()).profile) redirect(next);
  return (
    <main className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <section className="flex flex-col justify-between gap-10 bg-leaf px-6 py-8 sm:px-12 lg:py-12">
        <Link href="/" className="flex items-center gap-2.5 font-display text-xl font-bold"><TwiggyMark /> Twiggy</Link>
        <div className="max-w-xl space-y-5">
          <h1 className="text-4xl leading-[1.05] font-semibold text-balance sm:text-5xl">Say what you feel like. Genie finds it.</h1>
          <p className="max-w-md text-lg text-subtle">Your diet, allergies and budget come along to every search. Nothing is ordered until you confirm it.</p>
        </div>
        <ul className="hidden max-w-md space-y-3 text-[15px] lg:block" aria-label="Things you can say">
          {["Something spicy under ₹300, no peanuts", "Swap the paneer for something milder", "Make it two"].map((t) => (
            <li key={t} className="w-fit rounded-2xl rounded-bl-md bg-surface px-4 py-2.5">{t}</li>
          ))}
        </ul>
      </section>
      <section className="flex items-start justify-center px-6 py-10 lg:items-center">
        <LoginForm next={next} evalLogin={getConfig().GENIE_EVAL_LOGIN} />
      </section>
    </main>
  );
}
