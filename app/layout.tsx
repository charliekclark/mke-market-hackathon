import type { Metadata } from "next";
import "mapbox-gl/dist/mapbox-gl.css";
import "./styles/tokens.css";
import "./styles/bundle.css";
import "./styles/app.css";
import { Nav } from "@/components/Nav";

export const metadata: Metadata = {
  title: "Milwaukee market map — AI in Real Estate Lab",
  description: "Apartment market research for the Milwaukee metro by municipality: Census, HUD, Zillow, BLS and permit data with a map and a chat.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="light">
      <body>
        <Nav />
        <main>{children}</main>
      </body>
    </html>
  );
}
