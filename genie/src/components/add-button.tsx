"use client";
import { Minus, Plus } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { useState } from "react";
import { rupees } from "@/lib/utils";
import { useShop } from "./shop";
import { Button } from "./ui/button";

/** Turns into a counter as soon as the dish is in the cart. The number always comes from the backend. */
export function AddButton({ dishId, name, price, disabled, quantity = 1 }: { dishId: string; name: string; price?: number; disabled?: boolean; quantity?: number }) {
  const { cart, cartBusy, changeCart } = useShop();
  const count = cart?.items.find((i) => i.dish_id === dishId)?.quantity ?? 0;
  return <Stepper count={count} name={name} price={price} busy={cartBusy} disabled={disabled} where="cart"
    onAdd={() => changeCart(dishId, quantity, "add")} onSet={(n) => changeCart(dishId, n, "set")} />;
}

interface StepperProps { count: number; name: string; price?: number; busy: boolean; disabled?: boolean; where: string; onAdd: () => Promise<unknown>; onSet: (n: number) => Promise<unknown> }
export function Stepper({ count, name, price, busy, disabled, where, onAdd, onSet }: StepperProps) {
  const [mine, setMine] = useState(false);
  const run = async (change: Promise<unknown>) => {
    setMine(true);
    await change;
    setMine(false);
  };
  const off = disabled || busy;
  return (
    <div className="relative h-9 w-26" aria-busy={mine}>
      <AnimatePresence initial={false} mode="popLayout">
        {count === 0 ? (
          <motion.div key="add" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} transition={{ duration: 0.14 }}>
            <Button size="sm" variant="outline" className="h-9 w-full border-primary/50 text-primary" disabled={off} aria-label={`Add ${name} to ${where}${price ? ` for ${rupees(price)}` : ""}`} onClick={() => void run(onAdd())}><Plus /> Add</Button>
          </motion.div>
        ) : (
          <motion.div key="count" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} transition={{ duration: 0.14 }}
            className="flex h-9 items-center justify-between rounded-lg bg-primary text-on-primary">
            <button type="button" className="grid size-9 place-items-center rounded-lg hover:bg-primary-hover disabled:opacity-60" disabled={busy} aria-label={`One less ${name}`} onClick={() => void run(onSet(count - 1))}><Minus className="size-4" /></button>
            <motion.span key={count} initial={{ y: -8, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.16 }} className="tabular font-semibold" aria-label={`${count} in ${where}`}>{count}</motion.span>
            <button type="button" className="grid size-9 place-items-center rounded-lg hover:bg-primary-hover disabled:opacity-60" disabled={off || count >= 20} aria-label={`One more ${name}`} onClick={() => void run(onSet(count + 1))}><Plus className="size-4" /></button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
