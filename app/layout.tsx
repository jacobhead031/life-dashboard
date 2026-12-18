import type { Metadata } from "next";
import { Newsreader, IBM_Plex_Sans, IBM_Plex_Mono } from "next/font/google";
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
      className={`${head.variable} ${sans.variable} ${mono.variable}`}
    >
      <body>{children}</body>
    </html>
  );
}
