"use client";
import { Check, Copy, EyeOff, Share2, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/api";
import { leaveForGenie } from "@/lib/handoff";
import { play } from "@/lib/sound";
import type { BrowseDish, Group, OrderStatus } from "@/lib/types";
import { rupees } from "@/lib/utils";
import { Stepper } from "./add-button";
import { MenuList } from "./menu-list";
import { useShop } from "./shop";
import { Button } from "./ui/button";

const PROGRESS: Record<OrderStatus, string> = {
  PLACED: "The order is placed.", ACCEPTED: "The restaurant accepted the order.", PREPARING: "The food is being cooked.",
  OUT_FOR_DELIVERY: "The food is on the way.", DELIVERED: "The food has arrived. Enjoy!", CANCELLED: "The order was cancelled.",
};
const REFRESH_MS = 4000;

export function GroupRoom({ initial, dishes, hidden }: { initial: Group; dishes: BrowseDish[]; hidden: number }) {
  const router = useRouter();
  const { refreshCart, profile } = useShop();
  const [group, setGroup] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);
  const path = `/api/groups/${encodeURIComponent(group.code)}`;
  const changes = useRef(0);
  useEffect(() => setLink(`${location.origin}/group/${initial.code}`), [initial.code]);

  // What the friends do shows up by itself. An answer that is older than our own change is dropped.
  const over = group.status === "EXPIRED" || group.order_status === "DELIVERED" || group.order_status === "CANCELLED";
  const refresh = useCallback(async () => {
    const before = changes.current;
    const next = await api<Group>(path).catch(() => null);
    if (next && before === changes.current) setGroup(next);
  }, [path]);
  useEffect(() => {
    if (over) return;
    const timer = setInterval(() => { if (!document.hidden) void refresh(); }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [over, refresh]);

  const change = async (body: object): Promise<Group | null> => {
    changes.current++;
    setBusy(true);
    try {
      const next = await api<Group>(path, "POST", body);
      setGroup(next);
      return next;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That didn't work. Please try again.");
      if (e instanceof ApiError) setTimeout(() => void refresh(), 0);
      return null;
    } finally {
      changes.current++;
      setBusy(false);
    }
  };
  const pick = async (dish_id: string, quantity: number) => { if (await change({ action: "pick", dish_id, quantity })) play(quantity === 0 ? "remove" : "add"); };
  const review = () => { leaveForGenie({ kind: "checkout" }); router.push("/genie"); };
  const close = async () => {
    if (!(await change({ action: "close", total: group.total }))) return;
    await refreshCart();
    review();
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast("Select the link and copy it.");
    }
  };
  const share = () => void navigator.share({ title: "Order with me on Twiggy", text: `Pick your food from ${group.restaurant_name}. I'll order for all of us.`, url: link }).catch(() => undefined);

  const open = group.status === "OPEN";
  const mine = group.people.find((p) => p.is_you);
  const budget = profile?.diet_preference?.default_budget ?? null;
  const empty = group.people.every((p) => p.picks.length === 0);
  return (
    <div className="mx-auto grid max-w-7xl items-start gap-8 px-4 pt-6 sm:px-6 lg:grid-cols-[1fr_22rem]">
      <header className="lg:col-span-2">
        <h1 className="text-3xl font-bold text-balance sm:text-4xl">{group.is_host ? `Order with friends from ${group.restaurant_name}` : `${group.host_name} is ordering from ${group.restaurant_name}`}</h1>
        <p className="mt-2 max-w-xl text-subtle">{group.is_host ? "Everyone with the link picks their own dishes. You order and pay for all." : `Pick what you'd like. ${group.host_name} orders for everyone, so dishes have to suit both of you.`}</p>
      </header>
      <div className="min-w-0 max-lg:order-2">
        {!group.restaurant_is_open && open && <p className="mt-4 rounded-xl bg-marigold-soft px-4 py-3 text-sm">This restaurant is closed right now. You can pick dishes, but it can&apos;t be ordered until the restaurant opens.</p>}
        {open ? (
          <>
            {hidden > 0 && <p className="mt-4 flex items-center gap-2 text-sm text-subtle"><EyeOff aria-hidden className="size-4 shrink-0" />{hidden} {hidden === 1 ? "dish is" : "dishes are"} hidden, because of your food preferences or the host&apos;s.</p>}
            <MenuList dishes={dishes} cuisine="" open restaurant={group.restaurant_name} restaurantId={group.restaurant_id} control={(d) => (
              <Stepper count={mine?.picks.find((p) => p.dish_id === d.id)?.quantity ?? 0} name={d.name} price={d.price} busy={busy} where="group order"
                onAdd={() => pick(d.id, 1)} onSet={(n) => pick(d.id, n)} />
            )} />
          </>
        ) : (
          <div role="status" className="mt-6 rounded-2xl bg-leaf p-6">
            <p className="text-lg font-semibold">{group.order_status ? PROGRESS[group.order_status] : group.status === "EXPIRED" ? "This group order has expired." : group.is_host ? "The list is closed and in your cart." : `The list is closed. ${group.host_name} is checking the order.`}</p>
            {group.status === "CLOSED" && !group.order_status && group.is_host && (
              <div className="mt-4 flex flex-wrap gap-3">
                <Button disabled={busy} onClick={review}>Review order</Button>
                <Button variant="outline" disabled={busy} onClick={() => void change({ action: "reopen" })}>Let friends pick again</Button>
              </div>
            )}
          </div>
        )}
      </div>
      <aside aria-label="Everyone's dishes" className="space-y-5 rounded-3xl border bg-surface p-5 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto">
        {open && (
          <div>
            <label htmlFor="invite" className="font-semibold">Invite link</label>
            <div className="mt-2 flex gap-2">
              <input id="invite" readOnly value={link} onFocus={(e) => e.target.select()} className="h-10 w-full min-w-0 rounded-lg border bg-background px-3 text-sm" />
              <Button size="icon" variant="outline" aria-label="Copy the link" onClick={() => void copy()}>{copied ? <Check /> : <Copy />}</Button>
              {typeof navigator !== "undefined" && link && "share" in navigator && <Button size="icon" variant="outline" aria-label="Share the link" onClick={share}><Share2 /></Button>}
            </div>
            <p className="mt-2 text-[13px] text-subtle">Friends sign in, so that their own allergies apply. Anyone with the link can join.</p>
          </div>
        )}
        <ul className="space-y-4">
          {group.people.map((p, i) => (
            <li key={i}>
              <p className="flex justify-between gap-3 font-semibold"><span className="min-w-0 break-words">{p.name}{p.is_you ? " (you)" : ""}{p.is_host && !p.is_you ? " (host)" : ""}</span><span className="tabular shrink-0">{rupees(p.subtotal)}</span></p>
              {p.picks.length === 0 && <p className="text-sm text-subtle">Nothing yet</p>}
              <ul>
                {p.picks.map((d) => (
                  <li key={d.id} className="flex min-h-9 items-center justify-between gap-2 text-sm">
                    <span>{d.quantity} × {d.name}</span>
                    {open && (p.is_you || group.is_host) && <Button size="iconSm" variant="danger" disabled={busy} aria-label={`Remove ${d.name} of ${p.name}`} onClick={() => void (p.is_you ? pick(d.dish_id, 0) : change({ action: "remove", pick_id: d.id }))}><Trash2 /></Button>}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
        <div className="space-y-3 border-t pt-4">
          <p className="flex justify-between text-lg font-semibold"><span>Total</span><span className="tabular">{rupees(group.total)}</span></p>
          {open && group.is_host && (
            <>
              {budget !== null && group.total > budget && <p className="text-[13px] text-subtle">This is above your usual budget of {rupees(budget)}. Going on means it&apos;s fine for this order.</p>}
              <Button className="w-full" disabled={busy || empty || !group.restaurant_is_open} onClick={() => void close()}>Close the list and review</Button>
              <p className="text-[13px] text-subtle">This replaces what is in your cart. Nothing is ordered until you confirm.</p>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
