"use client";
import { AnimatePresence, motion } from "framer-motion";
import { type FormEvent, useState } from "react";
import { api } from "@/lib/api";
import { forgetBrowseCity } from "@/lib/city";
import { ALLERGENS, DIETS, type Profile } from "@/lib/types";
import { cn, DIET_NAMES, words } from "@/lib/utils";
import { CityField } from "./city-field";
import { Button } from "./ui/button";
import { Chips, Field, FormError, Input } from "./ui/field";

const STEPS = ["Where should food go?", "What do you eat?", "Anything to avoid?"];
const ABOUT = {
  veg: "No meat, fish or egg", jain: "Vegetarian, without root vegetables", eggetarian: "Vegetarian, and egg", nonveg: "Everything",
} as const;

/** Three short steps after signing up. Every one can be skipped, and changed later in the account menu. */
export function Welcome({ profile, next }: { profile: Profile; next: string }) {
  const pref = profile.diet_preference;
  const [step, setStep] = useState(0);
  const [city, setCity] = useState(profile.city ?? "");
  const [address, setAddress] = useState(profile.address ?? "");
  const [diet, setDiet] = useState(pref?.diet);
  const [allergens, setAllergens] = useState(() => ALLERGENS.filter((a) => pref?.allergens.includes(a)));
  const [budget, setBudget] = useState(pref?.default_budget ? String(pref.default_budget) : "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const leave = () => location.assign(next);
  const forward = () => { setError(""); if (step === 2) leave(); else setStep(step + 1); };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (step === 0 && address.trim() && !city) return setError("Choose your city too, so that I know where the address is.");
    setBusy(true);
    setError("");
    try {
      if (step === 0 && city) {
        await api("/api/me", "PATCH", { address, city });
        forgetBrowseCity();
      }
      const last = step === 2 && (diet || allergens.length > 0 || budget);
      if ((step === 1 && diet) || last) await api("/api/me/diet", "PUT", { diet: diet ?? "nonveg", allergens, default_budget: budget ? Number(budget) : null });
      forward();
    } catch (e) {
      setError(e instanceof Error ? e.message : "This could not be saved. Try again, or skip it for now.");
    }
    setBusy(false);
  };
  return (
    <form onSubmit={save} className="flex flex-1 flex-col">
      <ol aria-label="Steps" className="mb-8 flex gap-2">
        {STEPS.map((s, i) => <li key={s} aria-current={i === step ? "step" : undefined} className={cn("h-1.5 flex-1 rounded-full transition-colors duration-300", i <= step ? "bg-primary" : "bg-line")}><span className="sr-only">{s}</span></li>)}
      </ol>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={step} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.18 }} className="space-y-6">
          <h1 className="text-3xl font-semibold sm:text-4xl">{STEPS[step]}</h1>
          {step === 0 && (
            <>
              <CityField label="City" value={city} onChange={setCity} hint="Every state capital, union territory and larger city is here" />
              <Field label="Delivery address" hint="Optional. You need it before your first order"><Input value={address} onChange={(e) => setAddress(e.target.value)} maxLength={300} autoComplete="street-address" placeholder="Flat, building, street and area" /></Field>
            </>
          )}
          {step === 1 && (
            <fieldset>
              <legend className="mb-4 text-subtle">You will only see dishes that fit.</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {DIETS.map((d) => (
                  <button key={d} type="button" aria-pressed={diet === d} onClick={() => setDiet(d)} className={cn("rounded-2xl border-2 bg-surface p-4 text-left transition active:scale-[.98]", diet === d ? "border-primary bg-leaf" : "border-line hover:border-primary/50")}>
                    <span className="block font-semibold">{DIET_NAMES[d]}</span><span className="text-sm text-subtle">{ABOUT[d]}</span>
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          {step === 2 && (
            <>
              <Chips legend="I'm allergic to (optional)" options={ALLERGENS} selected={allergens} name={words} onToggle={(a) => setAllergens((s) => (s.includes(a) ? s.filter((x) => x !== a) : [...s, a]))} />
              <p className="-mt-3 text-[13px] text-subtle">No allergies? Leave this empty. These are the only allergens that our menus record.</p>
              <Field label="Usual budget per order (₹)" hint="Optional. Genie asks before it goes above this"><Input type="number" min={1} max={100000} value={budget} onChange={(e) => setBudget(e.target.value)} /></Field>
            </>
          )}
          <FormError>{error}</FormError>
        </motion.div>
      </AnimatePresence>
      <div className="mt-10 flex items-center gap-2">
        {step > 0 && <Button variant="ghost" onClick={() => { setError(""); setStep(step - 1); }}>Back</Button>}
        <Button variant="ghost" className="ml-auto" onClick={forward}>Skip</Button>
        <Button type="submit" className="px-6" disabled={busy}>{step === 2 ? "Finish" : "Continue"}</Button>
      </div>
    </form>
  );
}
