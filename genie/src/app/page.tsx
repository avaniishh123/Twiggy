import { redirect } from "next/navigation";
import { GenieApp } from "@/components/genie-app";
import type { Profile } from "@/lib/types";
import { getProfile } from "@/server/commerce";
import { GenieError } from "@/server/errors";
import { readToken } from "@/server/session";

export default async function Home() {
  const token = await readToken();
  if (!token) redirect("/login");
  let profile: Profile;
  try {
    profile = await getProfile(token);
  } catch (error) {
    if (error instanceof GenieError && error.status === 401) redirect("/login");
    return (
      <main className="grid min-h-dvh place-items-center p-6 text-center">
        <div className="max-w-sm space-y-2">
          <h1 className="text-xl font-semibold">Twiggy isn&apos;t answering</h1>
          <p className="text-subtle">The ordering service can&apos;t be reached. Your cart and orders are safe.</p>
          <a href="/" className="inline-block pt-2 font-semibold text-primary underline underline-offset-4">Try again</a>
        </div>
      </main>
    );
  }
  return <GenieApp initialProfile={profile} />;
}
