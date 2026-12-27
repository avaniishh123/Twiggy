import Link from "next/link";
import type { ReactNode } from "react";
import { TwiggyMark } from "@/components/marks";
import { SiteHeader } from "@/components/site-header";
import { getPlace } from "@/server/viewer";

export default async function ShopLayout({ children }: { children: ReactNode }) {
  const place = await getPlace();
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader city={place?.city.name ?? null} />
      <main className="flex-1">{children}</main>
      <footer className="mt-16 border-t">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-8 gap-y-3 px-4 py-8 text-sm text-subtle sm:px-6">
          <span className="flex items-center gap-2 font-display text-base font-semibold text-foreground"><TwiggyMark className="size-6" /> Twiggy</span>
          <Link href="/restaurants" className="hover:text-foreground">Restaurants</Link>
          <Link href="/genie" className="hover:text-foreground">Ask Genie</Link>
          <span className="sm:ml-auto">A demo. Orders are simulated and nothing is charged. Pictures are illustrations.</span>
        </div>
      </footer>
    </div>
  );
}
