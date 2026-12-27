"use client";
import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { Chips, Field, FormError, Input, Select } from "@/components/ui/field";
import { api } from "@/lib/api";
import { ALLERGENS, DIETS, SERVED_CITIES } from "@/lib/types";
import { cn, DIET_NAMES, words } from "@/lib/utils";

type Mode = "login" | "signup" | "eval";

export function LoginForm({ evalLogin, next }: { evalLogin: boolean; next: string }) {
  const [mode, setMode] = useState<Mode>("login");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [allergens, setAllergens] = useState<(typeof ALLERGENS)[number][]>([]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    setBusy(true);
    setError("");
    try {
      if (mode !== "eval") await api(`/api/auth/${mode}`, "POST", f);
      else if (f.token?.trim()) await api("/api/auth/eval", "POST", { token: f.token.trim() });
      else await api("/api/auth/eval", "POST", { diet: f.diet, city: f.city, allergens, ...(f.budget && { budget: Number(f.budget) }) });
      location.assign(mode === "signup" ? `/welcome?next=${encodeURIComponent(next)}` : next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work. Please try again.");
      setBusy(false);
    }
  }

  const tabs: [Mode, string][] = [["login", "Sign in"], ["signup", "Create account"], ...(evalLogin ? [["eval", "Test profile"] as [Mode, string]] : [])];
  return (
    <div className="w-full max-w-sm">
      <div role="tablist" aria-label="How to sign in" className="mb-6 flex gap-1 rounded-xl bg-muted p-1">
        {tabs.map(([m, label]) => (
          <button key={m} role="tab" type="button" aria-selected={mode === m} onClick={() => { setMode(m); setError(""); }}
            className={cn("flex-1 rounded-lg px-2 py-2 text-sm font-semibold transition-colors", mode === m ? "bg-surface shadow-sm" : "text-subtle hover:text-foreground")}>
            {label}
          </button>
        ))}
      </div>
      <form key={mode} onSubmit={submit} className="space-y-4">
        {mode === "signup" && <Field label="Name"><Input name="name" autoComplete="name" required maxLength={100} /></Field>}
        {mode !== "eval" && (
          <>
            <Field label="Email"><Input name="email" type="email" autoComplete="email" required /></Field>
            <Field label="Password" hint={mode === "signup" ? "At least 8 characters" : undefined}>
              <Input name="password" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} required minLength={mode === "signup" ? 8 : undefined} />
            </Field>
          </>
        )}
        {mode === "eval" && (
          <>
            <p className="text-sm text-subtle">For testing only. Makes a new user with this profile, or signs in with a token from <code>POST /api/eval/token</code>.</p>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Diet"><Select name="diet">{DIETS.map((d) => <option key={d} value={d}>{DIET_NAMES[d]}</option>)}</Select></Field>
              <Field label="City"><Select name="city">{SERVED_CITIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
            </div>
            <Chips legend="Allergies (optional)" options={ALLERGENS} selected={allergens} name={words}
              onToggle={(a) => setAllergens((s) => (s.includes(a) ? s.filter((x) => x !== a) : [...s, a]))} />
            <Field label="Budget (₹)" hint="Optional"><Input name="budget" type="number" min={1} max={100000} /></Field>
            <Field label="Or paste a token"><Input name="token" autoComplete="off" spellCheck={false} /></Field>
          </>
        )}
        <FormError>{error}</FormError>
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? "One moment…" : mode === "login" ? "Sign in" : mode === "signup" ? "Create account" : "Start test session"}
        </Button>
      </form>
    </div>
  );
}
