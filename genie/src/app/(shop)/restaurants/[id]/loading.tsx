export default function Loading() {
  return (
    <div role="status" aria-label="Loading menu" className="mx-auto max-w-5xl px-4 pt-8 sm:px-6">
      <div className="h-44 animate-pulse rounded-3xl bg-muted" />
      <div className="mt-10 grid gap-4 md:grid-cols-2">{[1, 2, 3, 4, 5, 6].map((i) => <div key={i} className="h-32 animate-pulse rounded-2xl bg-muted" />)}</div>
    </div>
  );
}
