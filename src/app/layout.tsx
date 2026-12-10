import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import "./motion.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"], display: "swap", preload: true });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"], display: "swap", preload: true });

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://brainiac.vercel.app";

const title = "Brainiac: An MCP for Your Second Brain";
const description =
  "Sync your Claude Code and Codex sessions, GitHub, Notion and Markdown notes into one memory. Chat with it, or query it from any agent over MCP.";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title,
  description,
  applicationName: "Brainiac",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "32x32" },
      { url: "/logo.png", type: "image/png", sizes: "512x512" },
    ],
    shortcut: "/favicon.ico",
    apple: { url: "/apple-touch-icon.png", sizes: "180x180" },
  },
  openGraph: { title, description, siteName: "Brainiac", type: "website", url: "/" },
  twitter: { card: "summary_large_image", title, description },
};

export const viewport: Viewport = { themeColor: "#0A0A0A" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
      <body className="min-h-dvh">
        <div className="bg-dots" aria-hidden />
        <div className="relative z-10">{children}</div>
      </body>
    </html>
  );
}
