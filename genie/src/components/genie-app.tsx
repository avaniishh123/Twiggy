"use client";
import { Menu, ShoppingBag } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import type { Profile } from "@/lib/types";
import { CartPanel } from "./cart-panel";
import { Chat } from "./chat";
import { OrdersSheet } from "./orders-sheet";
import { DietSheet, ProfileSheet } from "./profile-sheets";
import { SettingsSheet } from "./settings-sheet";
import { type Panel, Sidebar } from "./sidebar";
import { useGenie } from "./use-genie";

export function GenieApp({ initialProfile }: { initialProfile: Profile }) {
  const genie = useGenie();
  const [profile, setProfile] = useState(initialProfile);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [details, setDetails] = useState(false);
  useEffect(() => setDetails(localStorage.getItem("genie-details") === "true"), []);

  const count = genie.cart?.items.reduce((n, i) => n + i.quantity, 0) ?? 0;
  const show = (next: Panel | null) => { setMenuOpen(false); setPanel(next); };
  const saved = (p: Profile) => { setProfile(p); setPanel(null); void genie.refreshCart(); };
  const sidebar = (
    <Sidebar genie={genie} profile={profile} onOpen={show}
      onPick={(id) => { setMenuOpen(false); void genie.openConversation(id); }} />
  );
  const checkout = () => { setCartOpen(false); void genie.send({ kind: "checkout" }); };

  return (
    <div className="grid h-dvh grid-cols-1 overflow-hidden md:grid-cols-[16rem_1fr] xl:grid-cols-[16rem_1fr_21rem]">
      <aside className="hidden min-h-0 border-r md:block" aria-label="Conversations and account">{sidebar}</aside>
      <main className="flex min-h-0 min-w-0 flex-col">
        <header className="flex items-center justify-between gap-2 border-b px-3 py-2 xl:hidden">
          <Button variant="ghost" size="icon" className="md:invisible" aria-label="Open menu" onClick={() => setMenuOpen(true)}><Menu /></Button>
          <span className="font-display font-semibold md:invisible">Genie</span>
          <Button variant="ghost" className="px-3" aria-label={`Open cart, ${count} items`} onClick={() => setCartOpen(true)}>
            <ShoppingBag /> <span className="tabular">{count}</span>
          </Button>
        </header>
        <Chat genie={genie} profile={profile} details={details} onEditDiet={() => setPanel("diet")} />
      </main>
      <aside className="hidden min-h-0 border-l bg-surface xl:block" aria-label="Your cart">
        <CartPanel genie={genie} onCheckout={checkout} />
      </aside>

      <Sheet open={menuOpen} onOpenChange={setMenuOpen} side="left" title="Menu">{sidebar}</Sheet>
      <Sheet open={cartOpen} onOpenChange={setCartOpen} title="Your cart"><CartPanel genie={genie} onCheckout={checkout} bare /></Sheet>
      <OrdersSheet open={panel === "orders"} onClose={() => setPanel(null)} />
      <ProfileSheet key={`p${panel}`} open={panel === "profile"} profile={profile} onClose={() => setPanel(null)} onSaved={saved} />
      <DietSheet key={`d${panel}`} open={panel === "diet"} profile={profile} onClose={() => setPanel(null)} onSaved={saved} />
      <SettingsSheet open={panel === "settings"} onClose={() => setPanel(null)} details={details}
        onDetails={(on) => { setDetails(on); localStorage.setItem("genie-details", String(on)); }} />
    </div>
  );
}
