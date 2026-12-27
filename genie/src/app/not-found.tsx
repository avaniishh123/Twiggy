import Link from "next/link";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center p-6 text-center">
      <div className="max-w-sm">
        <img src="/food/pani-puri.svg" alt="Illustration of Pani Puri" width={160} height={160} className="mx-auto" />
        <h1 className="mt-4 text-2xl font-semibold">This plate is empty</h1>
        <p className="mt-1.5 text-subtle">The page you opened doesn&apos;t exist, or the restaurant has left Twiggy.</p>
        <Link href="/restaurants" className="mt-5 inline-block font-semibold text-primary hover:underline">See restaurants</Link>
      </div>
    </main>
  );
}
