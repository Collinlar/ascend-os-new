import type { Metadata, Viewport } from "next";
import { Inter, Outfit, IBM_Plex_Mono } from "next/font/google";
import "./globals.css";

// Self-hosted at build time by next/font, so the identity typefaces cost no
// external request and cause no layout shift. That keeps the Ghanaian
// mobile performance budget intact while still using the brand faces.
// The v3 design's faces: Inter for body and UI, Outfit for headings. Both
// are variable fonts, so every weight comes from one file each.
const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const outfit = Outfit({
  subsets: ["latin"],
  variable: "--font-outfit",
  display: "swap",
});

const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-plex-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "AscendSME. Run the business. Build credibility.",
  description:
    "Start with what your business needs today. Everything stays connected as you grow. Sell, take orders, receive bookings, create documents and build a verifiable record of your business.",
  // Without a manifest the till is a website, not something a merchant can
  // put on a home screen and open like an app.
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "Ascend POS",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0A0E1A",
  // A till is held, tapped and sometimes knocked. Pinch zoom on a selling
  // grid only ever happens by accident, and a zoomed-in till mid-queue is
  // a cashier fighting the tool.
  maximumScale: 1,
  userScalable: false,
  // Handhelds increasingly have rounded corners and notches; the grid
  // should reach the edges without hiding a tile under one.
  viewportFit: "cover",
};

import WorkspaceNav from "@/components/shell/WorkspaceNav";
import OpeningFeedback from "@/components/shell/OpeningFeedback";

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${inter.variable} ${outfit.variable} ${plexMono.variable}`}>
      <body>
        {/* One shell for every workspace surface: the sidebar on a desktop,
            the tab bar on a phone. It steps aside when signed out, on the
            till and on the public pages. */}
        <WorkspaceNav>{children}</WorkspaceNav>
        {/* Every tap on a link answers at once, before the next page arrives. */}
        <OpeningFeedback />
      </body>
    </html>
  );
}
