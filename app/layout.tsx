import type { Metadata } from "next";
import { Geist_Mono, Manrope, Outfit } from "next/font/google";
import "./globals.css";

// Understory's website type: Manrope for text, Outfit for headings.
const manrope = Manrope({
  variable: "--font-manrope",
  subsets: ["latin"],
});

const outfit = Outfit({
  variable: "--font-outfit",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Content Approvals | Motion Vitality Pilates",
  description: "Review and approve the Motion Vitality Pilates social calendar.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      data-theme="verdant"
      className={`${manrope.variable} ${outfit.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
