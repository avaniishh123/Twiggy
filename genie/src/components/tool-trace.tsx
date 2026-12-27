"use client";
import { Check, ChevronDown, Info, LoaderCircle, ShieldAlert } from "lucide-react";
import { useEffect, useState } from "react";
import type { ToolPart, ToolStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

const DOING: Record<string, string> = {
  search_restaurants: "Searching restaurants", get_menu: "Reading the menu", add_to_cart: "Updating your cart",
  view_cart: "Checking your cart", preview_order: "Preparing the order preview", place_order: "Placing your order",
  track_order: "Checking your order", cancel_order: "Cancelling the order", save_delivery_details: "Saving where you are",
};
const STATUS: Record<ToolStatus, { label: string; icon: typeof Check; style: string }> = {
  running: { label: "Running", icon: LoaderCircle, style: "text-subtle [&_svg]:animate-spin" },
  ok: { label: "Success", icon: Check, style: "text-primary" },
  error: { label: "Not possible", icon: Info, style: "text-marigold" },
  blocked: { label: "Held back by a safety rule", icon: ShieldAlert, style: "text-marigold" },
};

/** Every row is one real call that the server reported while it ran. */
export function ToolTrace({ tools, details }: { tools: ToolPart[]; details: boolean }) {
  const [open, setOpen] = useState(details);
  useEffect(() => setOpen(details), [details]);
  return (
    <section aria-label="What Genie did" className="overflow-hidden rounded-xl border bg-surface text-sm">
      <ul className="divide-y">
        {tools.map((t) => {
          const { label, icon: Icon, style } = STATUS[t.status];
          return (
            <li key={t.id} className="px-3.5 py-2.5">
              <div className="flex items-start gap-2.5">
                <span className={cn("mt-0.5 [&_svg]:size-4", style)}><Icon aria-label={label} /></span>
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{t.status === "running" ? `${DOING[t.name] ?? t.name}…` : t.summary}</span>
                {t.ms !== undefined && <span className="tabular shrink-0 text-[13px] text-subtle">{t.ms} ms</span>}
              </div>
              {open && (
                <dl className="mt-2 ml-6.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px] text-subtle">
                  <dt>Tool</dt><dd className="font-mono text-foreground">{t.name}</dd>
                  <dt>Status</dt><dd className="text-foreground">{label}</dd>
                  <dt>Input</dt><dd className="font-mono text-foreground [overflow-wrap:anywhere]">{JSON.stringify(t.input)}</dd>
                </dl>
              )}
            </li>
          );
        })}
      </ul>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-1.5 border-t bg-muted/50 px-3.5 py-1.5 text-[13px] text-subtle transition-colors hover:text-foreground">
        <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} /> {open ? "Hide details" : "Show details"}
      </button>
    </section>
  );
}
