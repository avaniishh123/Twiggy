import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { GroupRoom } from "@/components/group-room";
import { Unreachable } from "@/components/place-notes";
import { getGroup, getGroupMenu } from "@/server/commerce";
import { GenieError } from "@/server/errors";
import { getViewer } from "@/server/viewer";

// The link lets people in, so no other site and no search engine should get to know it.
export const metadata: Metadata = { title: "Order with friends", robots: { index: false }, referrer: "no-referrer" };

export default async function GroupPage({ params }: { params: Promise<{ code: string }> }) {
  const [{ code }, viewer] = await Promise.all([params, getViewer()]);
  if (viewer.state === "out") redirect(`/login?next=${encodeURIComponent(`/group/${encodeURIComponent(code)}`)}`);
  if (viewer.state === "in") {
    try {
      const [group, menu] = await Promise.all([getGroup(viewer.token, code), getGroupMenu(viewer.token, code)]);
      return <GroupRoom initial={group} dishes={menu.dishes} hidden={menu.hidden} />;
    } catch (error) {
      if (error instanceof GenieError && (error.status === 404 || error.status === 422)) notFound();
    }
  }
  return <div className="mx-auto max-w-5xl px-4 pt-8 sm:px-6"><Unreachable /></div>;
}
