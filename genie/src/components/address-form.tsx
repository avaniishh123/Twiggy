"use client";
import { MapPin } from "lucide-react";
import { type FormEvent, useState } from "react";
import { api } from "@/lib/api";
import type { Profile } from "@/lib/types";
import { CityField } from "./city-field";
import { useShop } from "./shop";
import { Button } from "./ui/button";
import { Field, FormError, Input } from "./ui/field";
import type { Genie } from "./use-genie";

/** Asks for what is missing right in the chat, and then goes on with what the user wanted. */
export function AddressForm({ need, genie, live, request }: { need: "address" | "city"; genie: Genie; live: boolean; request: string }) {
  const { profile, setProfile, cart } = useShop();
  const [city, setCity] = useState(profile?.city ?? "");
  const [address, setAddress] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const known = need === "address" ? profile?.address : profile?.city;
  if (known || !live) {
    return known ? <p className="flex items-center gap-2 text-sm text-subtle"><MapPin aria-hidden className="size-4" /> {need === "address" ? `Delivering to ${known}` : `Your city is ${known}`}</p> : null;
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!city) return setError("Choose your city from the list.");
    if (need === "address" && address.trim().length < 8) return setError("Add your flat or house number, street and area.");
    setBusy(true);
    setError("");
    try {
      setProfile(await api<Profile>("/api/me", "PATCH", { address: address || (profile?.address ?? ""), city }));
      void genie.send(need === "address" && cart?.items.length ? { kind: "checkout" } : { kind: "message", text: request || `I'm in ${city}` });
    } catch (err) {
      setError(err instanceof Error ? err.message : "This could not be saved. Please try again.");
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} aria-label={need === "address" ? "Delivery address" : "Your city"} className="space-y-4 rounded-2xl border-2 border-primary bg-surface p-5">
      {need === "address" && <Field label="Delivery address"><Input value={address} onChange={(e) => setAddress(e.target.value)} maxLength={300} autoComplete="street-address" placeholder="Flat, building, street and area" /></Field>}
      <CityField label="City" value={city} onChange={setCity} />
      <FormError>{error}</FormError>
      <Button type="submit" disabled={busy || genie.streaming}>{need === "address" ? "Save and continue" : "Use this city"}</Button>
    </form>
  );
}
