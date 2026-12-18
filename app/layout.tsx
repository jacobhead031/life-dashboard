import type { Metadata } from "next";
import { Newsreader, IBM_Plex_Sans, IBM_Plex_Mono, Cormorant_Garamond } from "next/font/google";
import { cookies } from "next/headers";
import "./globals.css";

// Headlines and big numbers.
const head = Newsreader({ subsets: ["latin"], variable: "--font-head" });

const sans = IBM_Plex_Sans({
  weight: ["400", "500", "600", "700"],
  subsets: ["latin"],
  variable: "--font-sans",
});

const mono = IBM_Plex_Mono({
  weight: ["400", "500", "700"],
  subsets: ["latin"],
  variable: "--font-mono",
});

// Display serif for the life goals pages (.life in globals.css).
const cormorant = Cormorant_Garamond({
  weight: ["500", "600", "700"],
  style: ["normal", "italic"],
  subsets: ["latin"],
  variable: "--font-display",
});

export const metadata: Metadata = {
  title: "Brick",
  description: "Your day, at a glance.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Brick", statusBarStyle: "black-translucent" },
};

// ponytail: the browser bar stays dark in light mode; switch to generateViewport if that grates.
export const viewport = { themeColor: "#10151C" };

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Set by ThemeToggle; read here so the first paint is already in the right mode.
  const theme = (await cookies()).get("theme")?.value === "light" ? "light" : "dark";
  return (
    <html
      lang="en"
      data-theme={theme}
      className={`${head.variable} ${sans.variable} ${mono.variable} ${cormorant.variable}`}
    >
      <body>{children}</body>
    </html>
  );
}
