"use client";
import { MapPin } from "lucide-react";
import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api";
import type { City } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Input } from "./ui/field";

let loaded: Promise<City[]> | undefined;
const loadCities = () => (loaded ??= api<City[]>("/api/cities").catch((e: unknown) => { loaded = undefined; throw e; }));
const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[^a-z ]/g, "").trim();

/** Best match first: the start of the name, of an older name, of a later word, then the state. */
export function searchCities(cities: City[], text: string): City[] {
  const q = plain(text);
  if (!q) return [...cities].sort((a, b) => Number(b.served) - Number(a.served) || a.name.localeCompare(b.name));
  const score = (c: City) => {
    const names = [c.name, ...c.aliases].map(plain);
    if (names.includes(q)) return 0;
    if (names[0]!.startsWith(q)) return 1;
    if (names.some((n) => n.startsWith(q))) return 2;
    if (names.some((n) => n.includes(` ${q}`))) return 3;
    if (plain(c.state).startsWith(q)) return 4;
    return q.length > 2 && names.some((n) => n.includes(q)) ? 5 : 9;
  };
  return cities.map((c) => [score(c), c] as const).filter(([s]) => s < 9)
    .sort(([a, x], [b, y]) => a - b || Number(y.served) - Number(x.served) || x.name.localeCompare(y.name)).map(([, c]) => c);
}

/** A text box that searches all cities. Only a city from the list can be chosen. */
export function CityField({ label, hint, value, onChange, autoFocus, inline }: {
  label: string; hint?: string; value: string; onChange: (city: string) => void; autoFocus?: boolean;
  /** Shows the list in the page, for a dialog that has nothing else in it. */
  inline?: boolean;
}) {
  const id = useId();
  const [cities, setCities] = useState<City[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [text, setText] = useState(value);
  const [typed, setTyped] = useState(false);
  const [open, setOpen] = useState(Boolean(inline));
  const [at, setAt] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => { loadCities().then(setCities, () => setFailed(true)); }, []);
  useEffect(() => { setText(value); setTyped(false); }, [value]);
  const found = useMemo(() => searchCities(cities ?? [], typed ? text : "").slice(0, 60), [cities, text, typed]);
  useEffect(() => { list.current?.children[at]?.scrollIntoView({ block: "nearest" }); }, [at]);

  const choose = (c: City) => {
    setText(c.name);
    setTyped(false);
    if (!inline) setOpen(false);
    onChange(c.name);
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
      setAt((i) => Math.max(0, Math.min(found.length - 1, i + (e.key === "ArrowDown" ? 1 : -1))));
    } else if (e.key === "Enter" && open && found[at]) {
      e.preventDefault();
      choose(found[at]);
    } else if (e.key === "Escape" && open && !inline) {
      e.stopPropagation();
      setOpen(false);
    }
  };
  const leave = () => {
    if (inline) return;
    setOpen(false);
    const exact = typed ? searchCities(cities ?? [], text)[0] : undefined;
    if (exact && [exact.name, ...exact.aliases].some((n) => plain(n) === plain(text))) choose(exact);
    else { setText(value); setTyped(false); }
  };
  return (
    <div className="relative">
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">{label}</label>
      <Input id={id} role="combobox" aria-expanded={open} aria-controls={`${id}-list`} aria-autocomplete="list"
        aria-activedescendant={open && found[at] ? `${id}-${at}` : undefined} autoComplete="off" autoFocus={autoFocus}
        placeholder="Type a city or state" value={text} onFocus={(e) => { setOpen(true); e.target.select(); }} onBlur={leave} onKeyDown={key}
        onChange={(e) => { setText(e.target.value); setTyped(true); setOpen(true); setAt(0); }} />
      {hint && <p className="mt-1.5 text-[13px] text-subtle">{hint}</p>}
      {open && (
        <ul ref={list} id={`${id}-list`} role="listbox" aria-label="Cities"
          className={cn("overflow-y-auto rounded-xl border bg-surface p-1 [scrollbar-width:thin]", inline ? "mt-3 h-72" : "absolute inset-x-0 top-[4.25rem] z-20 max-h-64 shadow-lg")}>
          {failed && <li className="px-3 py-2 text-sm text-subtle">The list of cities didn&apos;t load. Close this and try again.</li>}
          {!cities && !failed && [1, 2, 3].map((i) => <li key={i} className="m-2 h-6 animate-pulse rounded bg-muted" />)}
          {cities && found.length === 0 && <li className="px-3 py-2 text-sm text-subtle">No city matches “{text}”. Try the nearest larger city.</li>}
          {found.map((c, i) => (
            <li key={`${c.name}-${c.state}`} id={`${id}-${i}`} role="option" aria-selected={c.name === value}
              onPointerDown={(e) => { e.preventDefault(); choose(c); }} onPointerMove={() => setAt(i)}
              className={cn("flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-[15px]", i === at && "bg-muted", c.name === value && "font-semibold")}>
              <MapPin aria-hidden className={cn("size-4 shrink-0", c.served ? "text-primary" : "text-line")} />
              <span className="min-w-0 truncate">{c.name}<span className="ml-2 text-[13px] font-normal text-subtle">{c.state}</span></span>
              {c.served && <span className="ml-auto shrink-0 text-[13px] font-medium text-primary">Delivers now</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
