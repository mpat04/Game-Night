import type { Metadata, Viewport } from "next";
import { Fredoka, Nunito } from "next/font/google";
import "./globals.css";

const fredoka = Fredoka({ variable: "--font-fredoka", subsets: ["latin"], weight: ["500", "600", "700"] });
const nunito = Nunito({ variable: "--font-nunito", subsets: ["latin"], weight: ["400", "600", "700", "800"] });

export const metadata: Metadata = {
  title: "Game Night",
  description: "Start a lobby, share the code, and play games with friends. No accounts needed.",
};

export const viewport: Viewport = {
  themeColor: "#fff6ea",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${fredoka.variable} ${nunito.variable}`}>
      <body className="antialiased">
        {/* One <main> for the whole app: Next keeps a page you navigated away from mounted (hidden), so pages must not bring their own. */}
        <main>{children}</main>
      </body>
    </html>
  );
}
