import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

const box = "h-10 w-full rounded-lg border bg-surface px-3 text-[15px] placeholder:text-subtle disabled:opacity-60";

export const Input = ({ className, ...props }: ComponentProps<"input">) => <input className={cn(box, className)} {...props} />;
export const Select = ({ className, ...props }: ComponentProps<"select">) => <select className={cn(box, className)} {...props} />;

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="block text-[13px] text-subtle">{hint}</span>}
    </label>
  );
}

export function Chips<T extends string>({ legend, options, selected, onToggle, name }: {
  legend: string; options: readonly T[]; selected: readonly T[]; onToggle: (value: T) => void; name: (value: T) => string;
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => {
          const on = selected.includes(o);
          return (
            <button key={o} type="button" aria-pressed={on} onClick={() => onToggle(o)}
              className={cn("rounded-full border px-3 py-1.5 text-sm transition-colors", on ? "border-primary bg-leaf font-semibold" : "bg-surface hover:bg-muted")}>
              {name(o)}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export const FormError = ({ children }: { children?: ReactNode }) =>
  children ? <p role="alert" className="rounded-lg bg-chili-soft px-3 py-2 text-sm text-chili">{children}</p> : null;
