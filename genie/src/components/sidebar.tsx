"use client";
import { Leaf, LogOut, MessageSquarePlus, Package, Settings, Store, Trash2, UserRound } from "lucide-react";
import Link from "next/link";
import type { Profile } from "@/lib/types";
import { cn, DIET_NAMES, rupees, words } from "@/lib/utils";
import { GenieMark } from "./marks";
import type { Panel } from "./shop";
import { signOut } from "./site-header";
import type { Genie } from "./use-genie";

export function Sidebar({ genie, profile, onOpen, onPick }: {
  genie: Genie; profile: Profile; onOpen: (panel: Panel) => void; onPick: (id: string | undefined) => void;
}) {
  const pref = profile.diet_preference;
  const row = "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors hover:bg-muted [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-subtle";
  return (
    <div className="flex h-full flex-col">
      <div className="hidden items-center gap-2.5 px-4 pt-5 pb-4 md:flex">
        <GenieMark /> <span className="font-display text-xl font-semibold">Genie</span>
      </div>
      <div className="px-3 max-md:pt-3">
        <button type="button" onClick={() => onPick(undefined)} className={cn(row, "border bg-surface font-semibold")}><MessageSquarePlus /> New conversation</button>
        <Link href="/" className={cn(row, "mt-1")}><Store /> Restaurants and home</Link>
      </div>
      <nav aria-label="Previous conversations" className="mt-4 min-h-0 flex-1 overflow-y-auto px-3">
        <h2 className="px-3 pb-1 font-sans text-[13px] font-medium tracking-normal text-subtle">Conversations</h2>
        {genie.conversations === null && <div className="mx-3 my-2 h-4 animate-pulse rounded bg-muted" />}
        {genie.conversations?.length === 0 && <p className="px-3 py-1 text-sm text-subtle">Your chats will show up here.</p>}
        <ul>
          {genie.conversations?.map((c) => (
            <li key={c.id} className="group relative">
              <button type="button" onClick={() => onPick(c.id)} aria-current={c.id === genie.conversationId || undefined}
                className={cn("block w-full truncate rounded-lg py-2 pr-9 pl-3 text-left text-sm transition-colors hover:bg-muted", c.id === genie.conversationId && "bg-leaf font-semibold")}>
                {c.title}
              </button>
              <button type="button" aria-label={`Delete conversation: ${c.title}`}
                onClick={() => { if (confirm("Delete this conversation? Your orders stay.")) void genie.deleteConversation(c.id); }}
                className="absolute top-1/2 right-1 -translate-y-1/2 rounded-md p-1.5 text-subtle opacity-0 group-hover:opacity-100 hover:text-chili focus-visible:opacity-100 max-md:opacity-100">
                <Trash2 className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <div className="space-y-0.5 border-t p-3">
        <button type="button" className={row} onClick={() => onOpen("orders")}><Package /> Orders</button>
        <button type="button" className={row} onClick={() => onOpen("diet")}>
          <Leaf />
          <span className="min-w-0">
            Food preferences
            <span className="block truncate text-[13px] font-normal text-subtle">
              {pref ? [DIET_NAMES[pref.diet], pref.allergens.length ? `no ${pref.allergens.map(words).join(", ")}` : null, pref.default_budget ? rupees(pref.default_budget) : null].filter(Boolean).join(" · ") : "Not set yet"}
            </span>
          </span>
        </button>
        <button type="button" className={row} onClick={() => onOpen("profile")}>
          <UserRound /><span className="min-w-0">Profile<span className="block truncate text-[13px] font-normal text-subtle">{profile.name}</span></span>
        </button>
        <button type="button" className={row} onClick={() => onOpen("settings")}><Settings /> Settings</button>
        <button type="button" className={row} onClick={signOut}><LogOut /> Sign out</button>
      </div>
    </div>
  );
}
