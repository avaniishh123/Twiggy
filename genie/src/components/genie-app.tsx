"use client";
import { Menu, ShoppingBag } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { takeHandoff } from "@/lib/handoff";
import { CartPanel } from "./cart-panel";
import { Chat } from "./chat";
import { useShop } from "./shop";
import { Sidebar } from "./sidebar";
import { CartCount } from "./site-header";
import { useGenie } from "./use-genie";

export function GenieApp() {
  const genie = useGenie();
  const { profile, count, setPanel, details } = useShop();
  const [menuOpen, setMenuOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const { send } = genie;
  // What the user asked for on another page.
  useEffect(() => {
    const request = takeHandoff();
    if (request) void send(request);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the page opens
  }, []);
  if (!profile) return null;

  const sidebar = (
    <Sidebar genie={genie} profile={profile} onOpen={(panel) => { setMenuOpen(false); setPanel(panel); }}
      onPick={(id) => { setMenuOpen(false); void genie.openConversation(id); }} />
  );
  const checkout = () => { setCartOpen(false); void send({ kind: "checkout" }); };
  return (
    <div className="grid h-dvh grid-cols-1 overflow-hidden md:grid-cols-[16rem_1fr] xl:grid-cols-[16rem_1fr_21rem]">
      <aside className="hidden min-h-0 border-r md:block" aria-label="Conversations and account">{sidebar}</aside>
      <main className="flex min-h-0 min-w-0 flex-col">
        <header className="flex items-center justify-between gap-2 border-b px-3 py-2 xl:hidden">
          <Button variant="ghost" size="icon" className="md:invisible" aria-label="Open menu" onClick={() => setMenuOpen(true)}><Menu /></Button>
          <span className="font-display font-semibold md:invisible">Genie</span>
          <Button variant="ghost" className="px-3" aria-label={`Open cart, ${count} items`} onClick={() => setCartOpen(true)}><ShoppingBag /> <CartCount count={count} /></Button>
        </header>
        <Chat genie={genie} profile={profile} details={details} onEditDiet={() => setPanel("diet")} />
      </main>
      <aside className="hidden min-h-0 border-l bg-surface xl:block" aria-label="Your cart"><CartPanel onCheckout={checkout} locked={genie.streaming} /></aside>
      <Sheet open={menuOpen} onOpenChange={setMenuOpen} side="left" title="Menu">{sidebar}</Sheet>
      <Sheet open={cartOpen} onOpenChange={setCartOpen} title="Your cart"><CartPanel onCheckout={checkout} locked={genie.streaming} bare /></Sheet>
    </div>
  );
}
