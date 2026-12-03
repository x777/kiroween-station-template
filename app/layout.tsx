import type { Metadata } from "next";
import type { ReactNode } from "react";
import { station } from "@/station";
import "./globals.css";

// The page title and description come from site of the station config (station-template task 9.2; Req 3.9).
export const metadata: Metadata = {
  title: station.config.site.title,
  description: station.config.site.description,
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
