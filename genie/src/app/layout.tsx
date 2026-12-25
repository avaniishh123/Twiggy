import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Toaster } from "sonner";
import "./globals.css";

export const metadata: Metadata = {
  title: "Genie by Twiggy",
  description: "Tell Genie what you feel like eating. It finds food that fits your diet, and orders only when you say yes.",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

// Runs before the first paint, so a dark page never flashes white.
const theme = `try{var t=localStorage.getItem("genie-theme");if(t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.classList.add("dark")}catch(e){}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: theme }} /></head>
      <body>
        {children}
        <Toaster position="top-center" toastOptions={{ style: { background: "var(--surface)", color: "var(--foreground)", border: "1px solid var(--line)" } }} />
      </body>
    </html>
  );
}
