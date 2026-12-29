import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { Navbar } from "@/components/navbar";
import "./globals.css";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "FindIt — AI-Powered Campus Lost & Found",
  description:
    "Connect found belongings with their rightful owners using Gemma 4 image understanding and secure ownership verification.",
  manifest: "/manifest.json",
};

export const viewport: Viewport = {
  themeColor: "#4338ca",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className={inter.className}>
        <div className="flex min-h-screen flex-col">
          <Navbar />
          <main className="flex-1">{children}</main>
          <footer className="border-t border-slate-200 bg-white py-6">
            <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 text-xs text-slate-500 sm:flex-row sm:px-6">
              <p>FindIt — Multi-college Campus Lost &amp; Found Platform</p>
              <p>Phase 1 Foundation</p>
            </div>
          </footer>
        </div>
      </body>
    </html>
  );
}
