import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Hanken_Grotesk } from "next/font/google";
import "./globals.css";

// Site type: Bricolage Grotesque for headings, Hanken Grotesk for text (see --font-display / --font-body).
const display = Bricolage_Grotesque({ variable: "--l-display", subsets: ["latin"], weight: ["400", "500", "600"] });
const body = Hanken_Grotesk({ variable: "--l-body", subsets: ["latin"], weight: ["400", "500", "600"] });

export const metadata: Metadata = {
  title: "Placify",
  appleWebApp: { title: "Placify" },
  description:
    "Placify turns student evidence into a verified skill profile and runs eligibility, drives and shortlists, with a T&P officer approving every decision that affects a student.",
};

// Colour of the phone status bar around the installed app (see manifest.ts).
export const viewport: Viewport = { themeColor: "#0b1f3f" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" data-scroll-behavior="smooth" className={`${display.variable} ${body.variable}`}>
      <body>{children}</body>
    </html>
  );
}
