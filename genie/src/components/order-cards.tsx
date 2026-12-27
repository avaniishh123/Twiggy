"use client";
import { Check, Clock, MapPin } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import type { Cart, Order, OrderStatus, Part, Preview } from "@/lib/types";
import { clock, cn, rupees } from "@/lib/utils";
import { isOver, useShop } from "./shop";
import type { Genie } from "./use-genie";

export function Bill({ bill, totalLabel = "Total" }: { bill: Pick<Cart, "subtotal" | "taxes" | "delivery_fee" | "final_total">; totalLabel?: string }) {
  const rows: [string, number][] = [["Subtotal", bill.subtotal], ["Taxes", bill.taxes], ["Delivery fee", bill.delivery_fee]];
  return (
    <dl className="tabular space-y-1 text-sm">
      {rows.map(([label, value]) => <div key={label} className="flex justify-between text-subtle"><dt>{label}</dt><dd>{rupees(value)}</dd></div>)}
      <div className="flex justify-between border-t pt-2 text-base font-semibold"><dt>{totalLabel}</dt><dd>{rupees(bill.final_total)}</dd></div>
    </dl>
  );
}

const Lines = ({ items }: { items: Cart["items"] }) => (
  <ul className="tabular space-y-1.5">
    {items.map((i) => (
      <li key={i.dish_id} className="flex justify-between gap-4">
        <span>{i.quantity} × {i.name} <span className="text-sm text-subtle">at {rupees(i.unit_price)}</span></span>
        <span className="shrink-0">{rupees(i.line_total)}</span>
      </li>
    ))}
  </ul>
);

const focusChat = () => document.querySelector<HTMLTextAreaElement>("form textarea")?.focus();

/** Seconds left before the preview runs out. */
function useSecondsLeft(until: string, active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return Math.max(0, Math.round((Date.parse(until) - now) / 1000));
}

export function PreviewCard({ preview, genie }: { preview: Preview; genie: Genie }) {
  const active = genie.pending?.ref === preview.ref;
  const left = useSecondsLeft(preview.expires_at, active);
  return (
    <section aria-label="Order preview" className={cn("rounded-2xl border-2 bg-surface p-5", active ? "border-primary" : "border-line opacity-70")}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-lg font-semibold">{preview.restaurant.name}</h3>
        <span className="text-sm text-subtle">{active ? "Not ordered yet" : "Closed preview"}</span>
      </div>
      <div className="mt-3 mb-4"><Lines items={preview.items} /></div>
      <Bill bill={preview} />
      <ul className="mt-4 space-y-1.5 text-sm text-subtle [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0">
        {preview.estimated_delivery_minutes !== null && <li className="flex gap-2"><Clock /> About {preview.estimated_delivery_minutes} minutes</li>}
        <li className="flex gap-2"><MapPin /> {preview.delivery_address}</li>
      </ul>
      {preview.warnings.map((w) => <p key={w} className="mt-3 rounded-lg bg-marigold-soft px-3 py-2 text-sm">{w}</p>)}
      {active && preview.additional_confirmation_required && <p className="mt-3 rounded-lg bg-marigold-soft px-3 py-2 text-sm">This is a large order, so I will ask you to approve the amount a second time.</p>}
      {active && (
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <Button disabled={genie.streaming} onClick={() => void genie.send({ kind: "confirm", ref: preview.ref })}><Check /> Confirm order</Button>
          <Button variant="outline" disabled={genie.streaming} onClick={focusChat}>Modify cart</Button>
          <span className="tabular ml-auto text-[13px] text-subtle">{left > 0 ? `Valid for ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : "Expired. Confirm to get a new preview"}</span>
        </div>
      )}
    </section>
  );
}

export function ApprovalCard({ approval, genie }: { approval: Extract<Part, { type: "approval" }>; genie: Genie }) {
  if (genie.pending?.ref !== approval.ref) return null;
  return (
    <section aria-label="Second approval" className="flex flex-wrap items-center gap-2 rounded-2xl border-2 border-marigold bg-marigold-soft p-5">
      <p className="mr-auto font-semibold">Approve {rupees(approval.total)}?</p>
      <Button variant="outline" disabled={genie.streaming} onClick={focusChat}>Modify cart</Button>
      <Button disabled={genie.streaming} onClick={() => void genie.send({ kind: "confirm", ref: approval.ref })}>Yes, order for {rupees(approval.total)}</Button>
    </section>
  );
}

const STEPS: [OrderStatus, string][] = [["PLACED", "Placed"], ["ACCEPTED", "Accepted"], ["PREPARING", "Preparing"], ["OUT_FOR_DELIVERY", "On the way"], ["DELIVERED", "Delivered"]];

/** The server pushes every change of status, so an open card moves by itself. */
export function OrderCard({ order: initial }: { order: Order }) {
  const { orders, followOrder, updateOrder } = useShop();
  const [saved, setSaved] = useState(initial);
  const order = orders[initial.order_id] ?? saved;
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const over = isOver(order.status);
  useEffect(() => {
    if (over) return;
    let here = true;
    // A card from an old conversation shows how the order was then.
    void api<Order>(`/api/orders/${initial.order_id}`).then((now) => { if (here) { setSaved(now); followOrder(now); } }, () => undefined);
    return () => { here = false; };
  }, [initial.order_id, over, followOrder]);

  const cancel = async () => {
    if (!confirm("Cancel this order?")) return;
    setBusy(true);
    setError("");
    try {
      const cancelled = await api<Order>(`/api/orders/${order.order_id}/cancel`, "POST");
      setSaved(cancelled);
      updateOrder(cancelled);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The order could not be cancelled.");
    }
    setBusy(false);
  };
  const times = new Map(order.status_history.map((h) => [h.status, h.at]));
  const at = STEPS.findIndex(([s]) => s === order.status);
  return (
    <section aria-label={`Order from ${order.restaurant.name}`} className="rounded-2xl border bg-surface p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-lg font-semibold">{order.restaurant.name}</h3>
        <span className="tabular font-semibold">{rupees(order.final_total)}</span>
      </div>
      <p className="text-sm text-subtle">{order.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}</p>
      <p className="mt-1 text-[13px] text-subtle">Order <span className="font-mono select-all [overflow-wrap:anywhere]">{order.order_id}</span></p>
      {order.status === "CANCELLED" ? (
        <p className="mt-4 rounded-lg bg-chili-soft px-3 py-2 text-sm text-chili">Cancelled at {clock(times.get("CANCELLED") ?? order.placed_at)}</p>
      ) : (
        <ol className="mt-4 space-y-2" aria-label="Order progress">
          {STEPS.map(([status, label], i) => (
            <li key={status} aria-current={i === at ? "step" : undefined} className={cn("flex items-center gap-3 text-sm", i > at && "text-subtle", i === at && "font-semibold")}>
              <span aria-hidden className={cn("grid size-5 place-items-center rounded-full border-2 transition-colors duration-500 [&_svg]:size-3", i <= at ? "border-primary bg-primary text-on-primary" : "border-line")}>{i <= at && <Check />}</span>
              <span className="flex-1">{label}</span>
              {times.has(status) && <span className="tabular font-normal text-subtle">{clock(times.get(status)!)}</span>}
            </li>
          ))}
        </ol>
      )}
      <div className="mt-4 flex items-center justify-between gap-3">
        <span className="text-sm text-subtle">{!over && order.estimated_delivery_time && `Expected around ${clock(order.estimated_delivery_time)}`}</span>
        {order.can_cancel && <Button variant="danger" size="sm" disabled={busy} onClick={() => void cancel()}>Cancel order</Button>}
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-chili">{error}</p>}
    </section>
  );
}
