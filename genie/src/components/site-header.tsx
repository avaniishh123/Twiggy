"use client";
import { ChevronDown, Leaf, LogOut, MapPin, Moon, Package, Search, Settings, ShoppingBag, Sun, UserRound, Volume2, VolumeX } from "lucide-react";
import { motion } from "framer-motion";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { DropdownMenu } from "radix-ui";
import { type FormEvent, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { browseCity } from "@/lib/city";
import { leaveForGenie } from "@/lib/handoff";
import { setSound, soundIsOn } from "@/lib/sound";
import { applyTheme } from "@/lib/theme";
import { CartPanel } from "./cart-panel";
import { CityField } from "./city-field";
import { GenieMark, TwiggyMark } from "./marks";
import { type Panel, useShop } from "./shop";
import { Button } from "./ui/button";
import { Sheet } from "./ui/sheet";

export function SiteHeader({ city }: { city: string | null }) {
  const router = useRouter();
  const path = usePathname();
  const { profile, count, signedIn, setPanel } = useShop();
  const [cartOpen, setCartOpen] = useState(false);
  const [cityOpen, setCityOpen] = useState(false);
  const search = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const q = String(new FormData(e.currentTarget).get("q")).trim();
    router.push(q ? `/restaurants?q=${encodeURIComponent(q)}` : "/restaurants");
  };
  const checkout = () => {
    leaveForGenie({ kind: "checkout" });
    router.push("/genie");
  };
  return (
    <header className="sticky top-0 z-30 border-b bg-background">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-1.5 px-4 sm:gap-2 sm:px-6">
        <Link href="/" className="mr-1 flex items-center gap-2 font-display text-xl font-bold" aria-label="Twiggy home"><TwiggyMark /><span className="max-sm:hidden">Twiggy</span></Link>
        <Button variant="ghost" className="min-w-0 px-2.5" onClick={() => setCityOpen(true)} aria-label={`Browsing ${city ?? "no city"}. Change city`}>
          <MapPin className="text-primary" /><span className="truncate">{city ?? "Choose a city"}</span><ChevronDown className="text-subtle" />
        </Button>
        {path !== "/" && (
          <form onSubmit={search} role="search" className="relative ml-2 hidden max-w-sm flex-1 lg:block">
            <Search aria-hidden className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle" />
            <input name="q" aria-label="Search restaurants and dishes" placeholder="Search restaurants and dishes" maxLength={100} className="h-10 w-full rounded-lg border bg-surface pr-3 pl-9 text-[15px] placeholder:text-subtle" />
          </form>
        )}
        <nav aria-label="Main" className="ml-auto flex items-center gap-0.5 sm:gap-1">
          <Button asChild variant="ghost" className="max-md:hidden"><Link href="/restaurants">Restaurants</Link></Button>
          <Button asChild variant="ghost" className="px-2.5"><Link href="/genie" aria-label="Ask Genie"><GenieMark className="size-6!" /><span className="max-md:hidden">Ask Genie</span></Link></Button>
          <QuickSettings />
          {signedIn && (
            <Button variant="ghost" className="px-2.5" onClick={() => setCartOpen(true)} aria-label={`Open cart, ${count} items`}>
              <ShoppingBag className="size-5!" /><CartCount count={count} />
            </Button>
          )}
          {!profile && <Button variant="ghost" size="icon" className="sm:hidden" aria-label="Settings" onClick={() => setPanel("settings")}><Settings /></Button>}
          {profile ? <Account name={profile.name} open={setPanel} /> : <Button asChild size="sm" className="ml-1 h-9"><Link href={`/login?next=${encodeURIComponent(path)}`}>Sign in</Link></Button>}
        </nav>
      </div>
      <Sheet open={cartOpen} onOpenChange={setCartOpen} title="Your cart"><CartPanel onCheckout={checkout} bare /></Sheet>
      <Sheet open={cityOpen} onOpenChange={setCityOpen} title="Where are you?" description="This changes the restaurants you see. Your delivery address stays in your profile.">
        <div className="p-5">
          <CityField inline autoFocus label="City" value={city ?? ""} onChange={(c) => { browseCity(c); setCityOpen(false); router.refresh(); }} />
        </div>
      </Sheet>
    </header>
  );
}

export const CartCount = ({ count }: { count: number }) => (
  <motion.span key={count} initial={{ scale: 1.6 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 420, damping: 16 }} className="tabular">{count}</motion.span>
);

export function QuickSettings() {
  const [dark, setDark] = useState(false);
  const [sound, setOn] = useState(false);
  const { panel } = useShop();
  useEffect(() => {
    setDark(document.documentElement.classList.contains("dark"));
    setOn(soundIsOn());
  }, [panel]);
  return (
    <>
      <Button variant="ghost" size="icon" className="max-sm:hidden" aria-label={dark ? "Use the light theme" : "Use the dark theme"} onClick={() => { applyTheme(dark ? "light" : "dark"); setDark(!dark); }}>{dark ? <Sun /> : <Moon />}</Button>
      <Button variant="ghost" size="icon" className="max-sm:hidden" aria-pressed={sound} aria-label="Sounds" title={sound ? "Sounds are on" : "Sounds are off"} onClick={() => { setSound(!sound); setOn(!sound); }}>{sound ? <Volume2 /> : <VolumeX />}</Button>
    </>
  );
}

const ROWS: [Panel, string, typeof Package][] = [["orders", "Orders", Package], ["diet", "Food preferences", Leaf], ["profile", "Profile and address", UserRound], ["settings", "Settings", Settings]];
export const signOut = () => void api("/api/auth/logout", "POST").finally(() => location.assign("/"));

function Account({ name, open }: { name: string; open: (panel: Panel) => void }) {
  const item = "flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium outline-none data-[highlighted]:bg-muted [&_svg]:size-4 [&_svg]:text-subtle";
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger aria-label={`Account of ${name}`} className="ml-1 grid size-9 shrink-0 place-items-center rounded-full bg-leaf font-semibold">{name.trim()[0]?.toUpperCase()}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={8} className="z-40 w-56 rounded-xl border bg-surface p-1.5 shadow-lg data-[state=open]:animate-in data-[state=open]:fade-in data-[state=open]:zoom-in-95">
          <p className="truncate px-3 pt-1.5 pb-2 text-[13px] text-subtle">{name}</p>
          {ROWS.map(([panel, label, Icon]) => <DropdownMenu.Item key={panel} className={item} onSelect={() => open(panel)}><Icon /> {label}</DropdownMenu.Item>)}
          <DropdownMenu.Separator className="my-1.5 border-t" />
          <DropdownMenu.Item className={item} onSelect={signOut}><LogOut /> Sign out</DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
