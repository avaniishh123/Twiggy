"use client";
import { X } from "lucide-react";
import { Dialog } from "radix-ui";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** A panel that slides in from the side. Radix handles focus, Escape and screen readers. */
export function Sheet({ open, onOpenChange, side = "right", title, description, children, className }: {
  open: boolean; onOpenChange: (open: boolean) => void; side?: "left" | "right";
  title: string; description?: string; children: ReactNode; className?: string;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/35 data-[state=closed]:animate-out data-[state=closed]:fade-out data-[state=open]:animate-in data-[state=open]:fade-in" />
        <Dialog.Content {...(description ? {} : { "aria-describedby": undefined })}
          className={cn(
            "fixed inset-y-0 z-50 flex w-[min(26rem,100vw)] flex-col bg-surface shadow-xl duration-200 data-[state=closed]:animate-out data-[state=open]:animate-in",
            side === "right"
              ? "right-0 data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right"
              : "left-0 w-[min(18rem,85vw)] data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left",
            className,
          )}>
          <header className="flex items-start justify-between gap-4 border-b px-5 py-4">
            <div>
              <Dialog.Title className="text-lg font-semibold">{title}</Dialog.Title>
              {description && <Dialog.Description className="mt-0.5 text-sm text-subtle">{description}</Dialog.Description>}
            </div>
            <Dialog.Close aria-label="Close" className="-mr-2 rounded-lg p-2 hover:bg-muted"><X className="size-4" /></Dialog.Close>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
