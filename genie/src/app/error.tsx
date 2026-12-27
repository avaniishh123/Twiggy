"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="grid min-h-dvh place-items-center p-6 text-center">
      <div className="max-w-sm">
        <h1 className="text-2xl font-semibold">That page didn&apos;t come out right</h1>
        <p className="mt-1.5 text-subtle">Your cart and orders are safe.</p>
        <button type="button" onClick={reset} className="mt-5 h-10 rounded-lg bg-primary px-4 font-semibold text-on-primary">Try again</button>
      </div>
    </main>
  );
}
