import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://brainiac.vercel.app";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: "Brainiac: One brain. All your intelligence.",
  description:
    "Brainiac absorbs every Claude Code and Codex session and your GitHub, then answers anything about your work. You're just the human proxy now.",
  openGraph: {
    title: "Brainiac: One brain. All your intelligence.",
    description: "Every Claude Code and Codex session plus your GitHub, in one brain you can chat with.",
    siteName: "Brainiac",
    type: "website",
  },
  twitter: { card: "summary_large_image", title: "Brainiac: One brain. All your intelligence." },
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
