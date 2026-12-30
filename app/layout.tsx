import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = { title: "Snowbrawl", description: "LAN snowball-fight-gone-wrong shooter" };
export const viewport: Viewport = { themeColor: "#0d1b33" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
