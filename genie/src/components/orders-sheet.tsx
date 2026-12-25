"use client";
import { useEffect, useState } from "react";
import { Sheet } from "@/components/ui/sheet";
import { api } from "@/lib/api";
import type { Order } from "@/lib/types";
import { day } from "@/lib/utils";
import { OrderCard } from "./order-cards";

export function OrdersSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    setOrders(null);
    setError("");
    void api<{ items: Order[] }>("/api/orders").then((r) => setOrders(r.items), (e: Error) => setError(e.message));
  }, [open]);
  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()} title="Orders" description="Your 20 newest orders">
      <div className="space-y-5 p-5">
        {error && <p role="alert" className="text-chili">{error}</p>}
        {!orders && !error && [1, 2].map((i) => <div key={i} className="h-40 animate-pulse rounded-2xl bg-muted" />)}
        {orders?.length === 0 && <p className="text-subtle">No orders yet. When you confirm one, you can follow it here.</p>}
        {orders?.map((o) => <div key={o.order_id}><p className="mb-1.5 text-sm text-subtle">{day(o.placed_at)}</p><OrderCard order={o} /></div>)}
      </div>
    </Sheet>
  );
}
