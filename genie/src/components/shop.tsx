"use client";
import { MotionConfig } from "framer-motion";
import { useRouter } from "next/navigation";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/api";
import { forgetBrowseCity } from "@/lib/city";
import { play } from "@/lib/sound";
import type { Cart, Order, OrderStatus, Profile } from "@/lib/types";
import { OrdersSheet } from "./orders-sheet";
import { DietSheet, ProfileSheet } from "./profile-sheets";
import { SettingsSheet } from "./settings-sheet";

export type Panel = "orders" | "profile" | "diet" | "settings";
export interface OrderNews { id: string; order: Order; text: string }

const NEWS: Partial<Record<OrderStatus, (o: Order) => string>> = {
  ACCEPTED: (o) => `${o.restaurant.name} accepted your order.`,
  PREPARING: (o) => `${o.restaurant.name} is cooking your food.`,
  OUT_FOR_DELIVERY: (o) => `Your food from ${o.restaurant.name} is on the way.`,
  DELIVERED: (o) => `Your food from ${o.restaurant.name} is here. Enjoy!`,
  CANCELLED: (o) => `Your order from ${o.restaurant.name} was cancelled.`,
};
export const isOver = (s: OrderStatus) => s === "DELIVERED" || s === "CANCELLED";
const problem = (e: unknown) => toast.error(e instanceof Error ? e.message : "That didn't work. Please try again.");

function useShopState(initialProfile: Profile | null) {
  const router = useRouter();
  const [profile, setProfile] = useState(initialProfile);
  const [cart, setCart] = useState<Cart | null>(null);
  const [cartBusy, setCartBusy] = useState(false);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [details, setDetails] = useState(false);
  const [orders, setOrders] = useState<Record<string, Order>>({});
  const [news, setNews] = useState<OrderNews | null>(null);
  const signedIn = profile !== null;

  const home = useRef(profile?.city);
  useEffect(() => {
    if (home.current !== profile?.city) forgetBrowseCity();
    home.current = profile?.city;
  }, [profile?.city]);

  const refreshCart = useCallback(() => api<Cart>("/api/cart").then(setCart, problem), []);
  useEffect(() => {
    setDetails(localStorage.getItem("genie-details") === "true");
    if (signedIn) void refreshCart();
  }, [signedIn, refreshCart]);

  // ---------- live orders ----------
  const known = useRef(new Map<string, Order>());
  const source = useRef<EventSource | null>(null);
  const updateOrder = useCallback((order: Order) => {
    const before = known.current.get(order.order_id);
    known.current.set(order.order_id, order);
    setOrders((all) => ({ ...all, [order.order_id]: order }));
    const text = before && before.status !== order.status ? NEWS[order.status]?.(order) : undefined;
    if (!text) return;
    setNews({ id: `${order.order_id}-${order.status}`, order, text });
    if (location.pathname !== "/genie") toast(text, { action: { label: "See order", onClick: () => setPanel("orders") } });
    if (order.status === "DELIVERED") play("delivered");
  }, []);
  const watchOrders = useCallback(() => {
    if (source.current && source.current.readyState !== EventSource.CLOSED) return;
    const es = (source.current = new EventSource("/api/orders/live"));
    es.addEventListener("order", (e) => updateOrder((JSON.parse((e as MessageEvent<string>).data) as { order: Order }).order));
    es.addEventListener("idle", () => {
      es.close();
      // An order that ended while the connection was down is not in the stream any more.
      for (const o of known.current.values()) if (!isOver(o.status)) void api<Order>(`/api/orders/${o.order_id}`).then(updateOrder, () => undefined);
    });
  }, [updateOrder]);
  useEffect(() => {
    if (!signedIn) return;
    watchOrders();
    return () => source.current?.close();
  }, [signedIn, watchOrders]);
  /** An order that was just placed. */
  const followOrder = useCallback((order: Order) => {
    if (!known.current.has(order.order_id)) {
      known.current.set(order.order_id, order);
      setOrders((all) => ({ ...all, [order.order_id]: order }));
    }
    if (!isOver(order.status)) watchOrders();
  }, [watchOrders]);

  // ---------- cart ----------
  const changeCart = useCallback(async (dish_id: string, quantity: number, mode: "add" | "set" | "replace_cart"): Promise<boolean> => {
    if (!signedIn) {
      toast("Sign in to fill a cart", {
        description: "Your diet and allergies then apply to every dish.",
        action: { label: "Sign in", onClick: () => router.push(`/login?next=${encodeURIComponent(location.pathname + location.search)}`) },
      });
      return false;
    }
    setCartBusy(true);
    try {
      setCart(await api<Cart>("/api/cart", "POST", { dish_id, quantity, mode }));
      play(mode === "set" && quantity === 0 ? "remove" : "add");
      if (mode === "replace_cart") toast.success("Started a new cart");
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.code === "DIFFERENT_RESTAURANT") {
        toast("Your cart has food from another restaurant", {
          description: "One order comes from one restaurant.",
          action: { label: "Start a new cart", onClick: () => void changeCart(dish_id, quantity, "replace_cart") },
        });
      } else problem(e);
      return false;
    } finally {
      setCartBusy(false);
    }
  }, [router, signedIn]);

  const saved = useCallback((next: Profile) => {
    if (next.city !== home.current) forgetBrowseCity();
    setProfile(next);
    setPanel(null);
    void refreshCart();
    router.refresh(); // the restaurant pages follow the diet
  }, [refreshCart, router]);
  const chooseDetails = useCallback((on: boolean) => {
    setDetails(on);
    localStorage.setItem("genie-details", String(on));
  }, []);

  return useMemo(() => ({
    profile, setProfile, saved, signedIn, cart, setCart, cartBusy, refreshCart, changeCart,
    panel, setPanel, details, chooseDetails, orders, news, updateOrder, followOrder,
    count: cart?.items.reduce((n, i) => n + i.quantity, 0) ?? 0,
  }), [profile, saved, signedIn, cart, cartBusy, refreshCart, changeCart, panel, details, chooseDetails, orders, news, updateOrder, followOrder]);
}

export type Shop = ReturnType<typeof useShopState>;
const Context = createContext<Shop | null>(null);
export function useShop(): Shop {
  const shop = useContext(Context);
  if (!shop) throw new Error("useShop needs a ShopProvider");
  return shop;
}

/** Everything that every page shares: who is signed in, the backend's cart, live orders and the account panels. */
export function ShopProvider({ initialProfile, children }: { initialProfile: Profile | null; children: ReactNode }) {
  const shop = useShopState(initialProfile);
  const { profile, panel, setPanel, saved } = shop;
  const close = () => setPanel(null);
  return (
    <Context.Provider value={shop}>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
      {profile && (
        <>
          <OrdersSheet open={panel === "orders"} onClose={close} />
          <ProfileSheet key={`p${panel}`} open={panel === "profile"} profile={profile} onClose={close} onSaved={saved} />
          <DietSheet key={`d${panel}`} open={panel === "diet"} profile={profile} onClose={close} onSaved={saved} />
        </>
      )}
      <SettingsSheet open={panel === "settings"} onClose={close} details={shop.details} onDetails={shop.chooseDetails} />
    </Context.Provider>
  );
}
