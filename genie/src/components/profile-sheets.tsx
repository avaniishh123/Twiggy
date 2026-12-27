"use client";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Chips, Field, FormError, Input } from "@/components/ui/field";
import { CityField } from "./city-field";
import { Sheet } from "@/components/ui/sheet";
import { api } from "@/lib/api";
import { ALLERGENS, DIETS, type Profile } from "@/lib/types";
import { DIET_NAMES, words } from "@/lib/utils";

interface Props { open: boolean; profile: Profile; onClose: () => void; onSaved: (profile: Profile) => void }

function useSave(onSaved: Props["onSaved"]) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async (path: string, method: string, body: unknown) => {
    setBusy(true);
    setError("");
    try {
      onSaved(await api<Profile>(path, method, body));
      toast.success("Saved");
    } catch (e) {
      setError(e instanceof Error ? e.message : "This could not be saved.");
    }
    setBusy(false);
  };
  return { error, busy, save, setError };
}

export function ProfileSheet({ open, profile, onClose, onSaved }: Props) {
  const { error, busy, save, setError } = useSave(onSaved);
  const [city, setCity] = useState(profile.city ?? "");
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!city) return setError("Choose your city from the list.");
    void save("/api/me", "PATCH", { ...Object.fromEntries(new FormData(event.currentTarget)), city });
  };
  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()} title="Profile" description={profile.email}>
      <form onSubmit={submit} className="space-y-4 p-5">
        <Field label="Name"><Input name="name" defaultValue={profile.name} required maxLength={100} autoComplete="name" /></Field>
        <Field label="Delivery address" hint="Needed before you can order"><Input name="address" defaultValue={profile.address ?? ""} maxLength={300} autoComplete="street-address" /></Field>
        <CityField label="City" value={city} onChange={setCity} hint="Genie searches here and measures delivery times from the city centre" />
        <FormError>{error}</FormError>
        <Button type="submit" disabled={busy}>Save profile</Button>
      </form>
    </Sheet>
  );
}

export function DietSheet({ open, profile, onClose, onSaved }: Props) {
  const pref = profile.diet_preference;
  const { error, busy, save, setError } = useSave(onSaved);
  const [diet, setDiet] = useState(pref?.diet);
  const [allergens, setAllergens] = useState(() => ALLERGENS.filter((a) => pref?.allergens.includes(a)));
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!diet) return setError("Choose what you eat.");
    const budget = new FormData(event.currentTarget).get("budget");
    void save("/api/me/diet", "PUT", { diet, allergens, default_budget: budget ? Number(budget) : null });
  };
  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()} title="Food preferences" description="Applied to every search, cart and order">
      <form onSubmit={submit} className="space-y-6 p-5">
        <Chips legend="I eat" options={DIETS} selected={diet ? [diet] : []} name={(d) => DIET_NAMES[d]} onToggle={setDiet} />
        <Chips legend="I'm allergic to (optional)" options={ALLERGENS} selected={allergens} name={words}
          onToggle={(a) => setAllergens((s) => (s.includes(a) ? s.filter((x) => x !== a) : [...s, a]))} />
        <p className="-mt-4 text-[13px] text-subtle">Leave this empty if you have none. These are the only allergens our menus record. For any other allergy, ask the restaurant.</p>
        <Field label="Usual budget per order (₹)" hint="Optional. Genie asks before it goes above this"><Input name="budget" type="number" min={1} max={100000} defaultValue={pref?.default_budget ?? ""} /></Field>
        <FormError>{error}</FormError>
        <Button type="submit" disabled={busy}>Save preferences</Button>
      </form>
    </Sheet>
  );
}
