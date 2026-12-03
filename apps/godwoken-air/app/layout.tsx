import type { Metadata } from "next";
import type { ReactNode } from "react";
import { station } from "@/station";
// The radio's structure from the core, then this station's skin: its palettes per theme, fonts and effect styles
// (station-template task 9.13).
import "@station/core/components/radio/radio.css";
import "./skin.css";

// The page title, description and small print come from site of the station config (station-template Req 3.9).
const { site } = station.config;
export const metadata: Metadata = { title: site.title, description: site.description };

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body>
        {children}
        {site.disclaimer || site.footer ? <footer className="station-print">{[site.footer, site.disclaimer].filter(Boolean).join(" ")}</footer> : null}
      </body>
    </html>
  );
}
