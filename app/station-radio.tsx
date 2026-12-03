"use client";
// The station's client entry (station-template task 6.3): it imports the content itself and renders the core's
// RadioApp, because the content holds functions (the licence index) that the server page cannot pass to a client
// component. The page passes only the serialisable `initial`.
import { RadioApp, type RadioInitial } from "@station/core/components/radio/RadioApp";
import { loadRadioContent } from "@/station-content";

const content = loadRadioContent();

export function StationRadio({ initial }: { initial: RadioInitial }) {
  return <RadioApp content={content} initial={initial} />;
}
