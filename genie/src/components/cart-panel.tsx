"use client";
import { Clock, Minus, Plus, ShoppingBag, Trash2 } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { rupees } from "@/lib/utils";
import { Bill } from "./order-cards";
import { FriendsButton } from "./friends-button";
import { DishPicture } from "./dish-picture";
import { useShop } from "./shop";

/** Shows the backend's cart. Every button sends a change and shows what came back. */
export function CartPanel({ onCheckout, bare, locked }: { onCheckout: () => void; bare?: boolean; locked?: boolean }) {
  const { cart, changeCart, cartBusy } = useShop();
  const busy = cartBusy || Boolean(locked);
  return (
    <div className="flex h-full flex-col">
      {!bare && <h2 className="px-5 pt-5 pb-4 text-xl font-semibold">Your cart</h2>}
      {cart === null ? (
        <div className="space-y-3 p-5" aria-label="Loading cart">{[1, 2].map((i) => <div key={i} className="h-10 animate-pulse rounded-lg bg-muted" />)}</div>
      ) : cart.items.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-subtle">
          <ShoppingBag className="size-8" />
          <p>Your cart is empty. Add a dish, or ask Genie for something, and it will show up here.</p>
        </div>
      ) : (
        <>
          <div className={`min-h-0 flex-1 overflow-y-auto px-5 ${bare ? "pt-4" : ""}`}>
            <p className="font-semibold">{cart.restaurant?.name}</p>
            {cart.restaurant && !cart.restaurant.is_open && <p className="mt-1 text-sm text-chili">Closed right now, so it can&apos;t take this order.</p>}
            {cart.estimated_delivery_minutes !== null && <p className="mt-0.5 flex items-center gap-1.5 text-sm text-subtle"><Clock className="size-3.5" /> About {cart.estimated_delivery_minutes} minutes</p>}
            <ul className="mt-3">
              <AnimatePresence initial={false}>
                {cart.items.map((item) => (
                  <motion.li key={item.dish_id} layout initial={{ opacity: 0, x: 28 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -28 }} transition={{ duration: 0.2 }} className="flex gap-3 border-t py-3">
                    <DishPicture name={item.name} className="size-14" />
                    <div className="min-w-0 flex-1">
                    <div className="flex justify-between gap-3">
                      <span className="font-medium">{item.name}</span>
                      <span className="tabular shrink-0">{rupees(item.line_total)}</span>
                    </div>
                    <div className="mt-2 flex items-center gap-1">
                      <Button size="iconSm" variant="outline" disabled={busy} aria-label={`One less ${item.name}`} onClick={() => void changeCart(item.dish_id, item.quantity - 1, "set")}><Minus /></Button>
                      <motion.span key={item.quantity} initial={{ scale: 1.5 }} animate={{ scale: 1 }} transition={{ duration: 0.18 }} className="tabular w-8 text-center font-semibold" aria-label={`Quantity ${item.quantity}`}>{item.quantity}</motion.span>
                      <Button size="iconSm" variant="outline" disabled={busy || item.quantity >= 20} aria-label={`One more ${item.name}`} onClick={() => void changeCart(item.dish_id, item.quantity + 1, "set")}><Plus /></Button>
                      <span className="tabular ml-2 text-sm text-subtle">{rupees(item.unit_price)} each</span>
                      <Button size="iconSm" variant="danger" className="ml-auto" disabled={busy} aria-label={`Remove ${item.name}`} onClick={() => void changeCart(item.dish_id, 0, "set")}><Trash2 /></Button>
                    </div>
                    </div>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
            {cart.warnings.map((w) => <p key={w} className="mb-3 rounded-lg bg-marigold-soft px-3 py-2 text-sm">{w}</p>)}
          </div>
          <div className="space-y-4 border-t p-5">
            <Bill bill={cart} />
            {cart.budget !== null && <p className="text-[13px] text-subtle">Budget for this order: {rupees(cart.budget)}</p>}
            <Button className="w-full" disabled={busy} onClick={onCheckout}>Review order</Button>
            {cart.restaurant && <FriendsButton restaurantId={cart.restaurant.restaurant_id} className="w-full" />}
          </div>
        </>
      )}
    </div>
  );
}
