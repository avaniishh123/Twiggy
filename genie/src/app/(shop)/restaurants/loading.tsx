import { GridSkeleton } from "@/components/restaurant-card";

export default function Loading() {
  return <div className="mx-auto max-w-7xl px-4 pt-8 sm:px-6"><div className="mb-6 h-9 w-64 animate-pulse rounded-lg bg-muted" /><div className="mb-8 h-10 animate-pulse rounded-lg bg-muted" /><GridSkeleton /></div>;
}
