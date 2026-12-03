import type { ReactNode } from "react";
import type { SkinEffect } from "../../lib/config/schema";
import { effectClasses } from "../../lib/radio/effects";
import type { ThemeName } from "../../lib/radio/theme";

/**
 * CSS/SVG cabinet with brand plate, speaker grille and the on-air block's show label (Req 10.4, 15.1). The name and
 * tagline are identity.name and identity.tagline, and each skin.effects flag that is on adds its class to the cabinet
 * (station-template task 9.12); the station's skin.css styles them.
 */
export function RadioCabinet({
  theme,
  name,
  tagline,
  effects,
  showLabel,
  lamp,
  children,
}: {
  theme: ThemeName;
  name: string;
  tagline: string;
  effects: Readonly<Partial<Record<SkinEffect, boolean>>>;
  showLabel?: string;
  lamp: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={["cabinet", ...effectClasses(effects)].join(" ")} data-theme={theme}>
      <div className="cabinet__crown" aria-hidden="true" />
      <header className="cabinet__plate">
        <div className="cabinet__brand">
          <h1 className="cabinet__name">{name}</h1>
          <p className="cabinet__tagline">{tagline}</p>
        </div>
        {lamp}
      </header>
      {showLabel ? <p className="cabinet__show">{showLabel}</p> : null}
      <div className="cabinet__body">{children}</div>
      <div className="cabinet__grille" aria-hidden="true">
        <svg viewBox="0 0 200 60" preserveAspectRatio="none">
          {Array.from({ length: 9 }, (_, i) => (
            <rect key={i} x="6" y={4 + i * 6} width="188" height="2.4" rx="1.2" />
          ))}
        </svg>
      </div>
      <div className="cabinet__feet" aria-hidden="true">
        <span />
        <span />
      </div>
    </div>
  );
}
