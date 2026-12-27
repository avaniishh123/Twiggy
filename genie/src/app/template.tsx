import type { ReactNode } from "react";

/** Next.js mounts this again for every page, so each page fades in. */
export default function Template({ children }: { children: ReactNode }) {
  return <div className="page-in">{children}</div>;
}
