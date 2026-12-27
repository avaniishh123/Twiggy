import { dishImage, lookOf } from "@/lib/food";
import { cn } from "@/lib/utils";

const cloth = (cuisine: string, strength = 26) => ({ background: `color-mix(in oklab, ${lookOf(cuisine).cloth} ${strength}%, var(--surface))` });

/** One dish, seen from above, on the cloth of its cuisine. */
export function DishPicture({ name, cuisine = "", className }: { name: string; cuisine?: string; className?: string }) {
  const src = dishImage(name) ?? dishImage(lookOf(cuisine).dish)!;
  return (
    <span className={cn("grid shrink-0 place-items-center overflow-hidden rounded-xl", className)} style={cuisine ? cloth(cuisine) : { background: "var(--muted)" }}>
      <img src={src} alt={`Illustration of ${name}`} width={400} height={400} loading="lazy" decoding="async" className="size-[92%] object-contain" />
    </span>
  );
}

/** A restaurant's cover shows its own best-rated dishes that fit the filters. */
export function Cover({ dishes, cuisine, className }: { dishes: string[]; cuisine: string; className?: string }) {
  const [main, side] = dishes;
  const picture = (name: string) => dishImage(name) ?? dishImage(lookOf(cuisine).dish)!;
  return (
    <div className={cn("relative overflow-hidden", className)} style={cloth(cuisine, 42)}>
      {side && <img src={picture(side)} alt={`Illustration of ${side}`} width={400} height={400} loading="lazy" decoding="async" className="cover-2 absolute top-[18%] -left-[9%] w-[52%]" />}
      <img src={picture(main ?? "")} alt={main ? `Illustration of ${main}` : ""} width={400} height={400} loading="lazy" decoding="async" className="cover-1 absolute -top-[8%] right-[-4%] w-[70%]" />
    </div>
  );
}
