"use client";
import { Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import type { Group } from "@/lib/types";
import { useShop } from "./shop";
import { Button } from "./ui/button";

/** Starts a group order, or goes back to the one that is open for this restaurant. */
export function FriendsButton({ restaurantId, className }: { restaurantId: string; className?: string }) {
  const { signedIn } = useShop();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const start = async () => {
    if (!signedIn) return router.push(`/login?next=${encodeURIComponent(location.pathname)}`);
    setBusy(true);
    try {
      router.push(`/group/${(await api<Group>("/api/groups", "POST", { restaurant_id: restaurantId })).code}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That didn't work. Please try again.");
      setBusy(false);
    }
  };
  return <Button variant="outline" className={className} disabled={busy} onClick={() => void start()}><Users /> Order with friends</Button>;
}
