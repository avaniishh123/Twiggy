"use client";
import { useEffect, useState } from "react";
import { Chips } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";

const THEMES = ["system", "light", "dark"] as const;
type Theme = (typeof THEMES)[number];

export function SettingsSheet({ open, onClose, details, onDetails }: { open: boolean; onClose: () => void; details: boolean; onDetails: (on: boolean) => void }) {
  const [theme, setTheme] = useState<Theme>("system");
  useEffect(() => setTheme((localStorage.getItem("genie-theme") as Theme | null) ?? "system"), []);
  const choose = (next: Theme) => {
    setTheme(next);
    localStorage.setItem("genie-theme", next);
    const dark = next === "dark" || (next === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", dark);
  };
  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()} title="Settings">
      <div className="space-y-6 p-5">
        <Chips legend="Appearance" options={THEMES} selected={[theme]} onToggle={choose} name={(t) => t[0]!.toUpperCase() + t.slice(1)} />
        <label className="flex items-start gap-3">
          <input type="checkbox" checked={details} onChange={(e) => onDetails(e.target.checked)} className="mt-1 size-4 accent-primary" />
          <span><span className="block text-sm font-medium">Always show tool details</span><span className="text-[13px] text-subtle">Name, input and status of every tool Genie uses</span></span>
        </label>
      </div>
    </Sheet>
  );
}
