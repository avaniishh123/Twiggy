"use client";
import { useEffect, useState } from "react";
import { Chips } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { setSound, soundIsOn } from "@/lib/sound";
import { applyTheme } from "@/lib/theme";

const THEMES = ["system", "light", "dark"] as const;
const LANGUAGES = ["en-IN", "hi-IN"] as const;
type Theme = (typeof THEMES)[number];

export function SettingsSheet({ open, onClose, details, onDetails }: { open: boolean; onClose: () => void; details: boolean; onDetails: (on: boolean) => void }) {
  const [theme, setTheme] = useState<Theme>("system");
  const [sound, setOn] = useState(false);
  const [aloud, setAloud] = useState(false);
  const [language, setLanguage] = useState<(typeof LANGUAGES)[number]>("en-IN");
  useEffect(() => {
    if (!open) return;
    setTheme((localStorage.getItem("genie-theme") as Theme | null) ?? "system");
    setOn(soundIsOn());
    setAloud(localStorage.getItem("twiggy-read-aloud") === "true");
    setLanguage(localStorage.getItem("twiggy-voice-language") === "hi-IN" ? "hi-IN" : "en-IN");
  }, [open]);
  const choose = (next: Theme) => {
    setTheme(next);
    applyTheme(next);
  };
  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()} title="Settings">
      <div className="space-y-6 p-5">
        <Chips legend="Appearance" options={THEMES} selected={[theme]} onToggle={choose} name={(t) => t[0]!.toUpperCase() + t.slice(1)} />
        <label className="flex items-start gap-3">
          <input type="checkbox" checked={sound} onChange={(e) => { setOn(e.target.checked); setSound(e.target.checked); }} className="mt-1 size-4 accent-primary" />
          <span><span className="block text-sm font-medium">Sounds</span><span className="text-[13px] text-subtle">When you add a dish, place an order, and when it arrives</span></span>
        </label>
        <label className="flex items-start gap-3">
          <input type="checkbox" checked={aloud} onChange={(e) => { setAloud(e.target.checked); localStorage.setItem("twiggy-read-aloud", String(e.target.checked)); }} className="mt-1 size-4 accent-primary" />
          <span><span className="block text-sm font-medium">Read Genie&apos;s replies aloud</span><span className="text-[13px] text-subtle">With your device&apos;s own voice</span></span>
        </label>
        <Chips legend="I speak to Genie in" options={LANGUAGES} selected={[language]} name={(l) => (l === "hi-IN" ? "Hindi" : "English or Hinglish")} onToggle={(l) => { setLanguage(l); localStorage.setItem("twiggy-voice-language", l); }} />
        <p className="-mt-4 text-[13px] text-subtle">Your browser turns speech into text. Some browsers, such as Chrome, send the sound to their maker for that.</p>
        <label className="flex items-start gap-3">
          <input type="checkbox" checked={details} onChange={(e) => onDetails(e.target.checked)} className="mt-1 size-4 accent-primary" />
          <span><span className="block text-sm font-medium">Always show tool details</span><span className="text-[13px] text-subtle">Name, input and status of every tool Genie uses</span></span>
        </label>
      </div>
    </Sheet>
  );
}
