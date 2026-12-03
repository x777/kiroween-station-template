import type { ReactNode } from "react";
import type { ThemeName } from "../../lib/radio/theme";

/** CSS/SVG cabinet with brand plate, speaker grille and the late-night show label (Req 10.4, 15.1). */
export function RadioCabinet({ theme, showLabel, lamp, children }: { theme: ThemeName; showLabel?: string; lamp: ReactNode; children: ReactNode }) {
  return (
    <div className="cabinet" data-theme={theme}>
      <div className="cabinet__crown" aria-hidden="true" />
      <header className="cabinet__plate">
        <div className="cabinet__brand">
          <h1 className="cabinet__name">Godwoken Air</h1>
          <p className="cabinet__tagline">The station that talks back</p>
        </div>
        {lamp}
      </header>
      {showLabel ? (
        <p className="cabinet__show" data-show="late-night">
          {showLabel}
        </p>
      ) : null}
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
