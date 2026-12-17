import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Inter } from "next/font/google";
import "@/components/arc/foundation.css";
import "./globals.css";
import { THEME_SCRIPT } from "@/lib/theme/theme-script";

const geist = Geist({ variable: "--font-geist", subsets: ["latin"] });
const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const mono = Geist_Mono({ variable: "--font-mono", subsets: ["latin"], preload: false });

const SITE = "https://replayline.vercel.app";
const DESCRIPTION = "Open a Claude Code session and see its timeline, its cost and its first error in seconds. Everything runs in your browser.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: "Replayline: see what your coding agent did", template: "%s · Replayline" },
  description: DESCRIPTION,
  openGraph: { type: "website", siteName: "Replayline", title: "See what your coding agent did, spent and broke", description: DESCRIPTION },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#141414" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geist.variable} ${inter.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
