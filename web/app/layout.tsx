import "@fontsource/big-shoulders-display/600";
import "@fontsource/big-shoulders-display/800";
import "@fontsource/big-shoulders-display/900";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";
import type { Metadata } from "next";
import { Providers } from "@/components/providers";
import { TopBar } from "@/components/top-bar";

export const metadata: Metadata = {
  title: "DEAD DROP — Trust Nobody. Reveal Nothing.",
  description:
    "An encrypted espionage game where identities remain secret, decisions remain hidden, and trust is your most dangerous weapon. Built on Zama FHEVM.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen">
        <Providers>
          <TopBar />
          <main className="relative">{children}</main>
        </Providers>
      </body>
    </html>
  );
}
