import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { Navbar } from "@/components/navbar";
import { AmbientBackground } from "@/components/ambient-background";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const metadata: Metadata = {
  title: "FindIt — AI-Powered Campus Lost & Found",
  description:
    "Multi-college campus lost-and-found platform powered by Google Gemma 4 and verified ownership claims.",
  manifest: "/manifest.json",
  icons: {
    icon: "/icon.svg",
    apple: "/icon.svg",
  },
};

export const viewport: Viewport = {
  themeColor: "#09090b",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={inter.variable}>
      <head>
        <link rel="preconnect" href="https://findit-9knj.onrender.com" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://findit-9knj.onrender.com" />
      </head>
      <body className={`${inter.className} min-h-screen antialiased`}>
        <AmbientBackground />
        <div className="relative z-10 flex min-h-screen flex-col">
          <Navbar />
          <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-8 sm:py-8 lg:px-12">
            {children}
          </main>
        </div>
      </body>
    </html>
  );
}
