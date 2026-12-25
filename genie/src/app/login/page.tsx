import { redirect } from "next/navigation";
import { LoginForm } from "@/components/login-form";
import { GenieMark } from "@/components/marks";
import { getProfile } from "@/server/commerce";
import { getConfig } from "@/server/config";
import { readToken } from "@/server/session";

export default async function LoginPage() {
  const token = await readToken();
  const signedIn = token ? await getProfile(token).then(() => true, () => false) : false;
  if (signedIn) redirect("/");
  return (
    <main className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <section className="flex flex-col justify-between gap-10 bg-leaf px-6 py-8 sm:px-12 lg:py-12">
        <div className="flex items-center gap-2.5 font-display text-lg font-semibold"><GenieMark /> Genie by Twiggy</div>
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
        <LoginForm evalLogin={getConfig().GENIE_EVAL_LOGIN} />
      </section>
    </main>
  );
}
