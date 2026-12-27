import { cn } from "@/lib/utils";

/** The lamp doubles as a serving pot. */
export function GenieMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn("size-8", className)}>
      <rect width="32" height="32" rx="9" fill="var(--primary)" />
      <path d="M6 17h13.2c2.8 0 3.6-2.6 6.8-2.6-.5 5-4 8.6-9.4 8.6h-3.2C9.200 23 6.600 20.600 6 17Z" fill="var(--on-primary)" />
      <path d="M12.500 14c-1.800-2.400 1.700-3.600 0-6.500M16.800 14c-1.300-1.800 1.300-2.700 0-4.900" stroke="var(--on-primary)" strokeWidth="1.700" strokeLinecap="round" fill="none" />
      <path d="M10.500 25.500h8" stroke="var(--on-primary)" strokeWidth="1.700" strokeLinecap="round" />
    </svg>
  );
}

const FOOD = {
  veg: { label: "Vegetarian", color: "#1b8a3e" },
  egg: { label: "Contains egg", color: "#c98a00" },
  nonveg: { label: "Non-vegetarian", color: "#a63a22" },
} as const;

/** The square mark that every food package in India carries. */
export function FoodMark({ type }: { type: keyof typeof FOOD }) {
  const { label, color } = FOOD[type];
  return (
    <svg viewBox="0 0 16 16" role="img" aria-label={label} className="mt-1 size-3.5 shrink-0">
      <title>{label}</title>
      <rect x="1" y="1" width="14" height="14" rx="2" fill="none" stroke={color} strokeWidth="2" />
      {type === "nonveg" ? <path d="M8 4.200 12 11.500H4Z" fill={color} /> : <circle cx="8" cy="8" r="3.300" fill={color} />}
    </svg>
  );
}

/** A sprig with two leaves, from the name. */
export function TwiggyMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn("size-8", className)}>
      <rect width="32" height="32" rx="9" fill="#0b6b47" />
      <path d="M16 26V13" stroke="#ffc247" strokeWidth="2.400" strokeLinecap="round" />
      <path d="M16 15C9.500 15.500 6.500 12 6 6.500 12.500 6 16 9 16 15Z" fill="#fff" />
      <path d="M16.500 20c5.500.4 8.600-2.300 9.300-7.500-5.700-.5-9.300 2.300-9.300 7.500Z" fill="#a7e3c3" />
    </svg>
  );
}
