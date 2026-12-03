import type { NowPlayingText } from "../../lib/radio/now-playing-text";

/** Polite live region with the honest now-playing text (Req 6.1, 6.11, 13.4). */
export function NowPlayingPanel({ text, itemType, previewClock }: { text: NowPlayingText; itemType: string; previewClock: boolean }) {
  return (
    <section className="panel" aria-label="Now playing" data-item-type={itemType}>
      <div className="panel__head">
        <span className="panel__kicker">Now playing</span>
        {previewClock ? <span className="panel__preview">Preview clock</span> : null}
      </div>
      <div aria-live="polite" aria-atomic="true" className="panel__live">
        <p className="panel__primary">{text.primary}</p>
        {text.secondary ? <p className="panel__secondary">“{text.secondary}”</p> : null}
      </div>
    </section>
  );
}
