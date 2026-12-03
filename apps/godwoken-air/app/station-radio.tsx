"use client";
// The station's client entry (station-template tasks 6.3 and 9.2): it imports the station from src/station.ts itself
// and renders the core's RadioApp, because the station holds functions (the licence index) that the server page
// cannot pass to a client component. The page passes only the serialisable `initial`.
import { RadioApp, type RadioInitial } from "@station/core/components/radio/RadioApp";
import { station } from "@/station";

export function StationRadio({ initial }: { initial: RadioInitial }) {
  return <RadioApp content={station} initial={initial} />;
}
