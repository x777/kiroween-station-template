"use client";
import { useEffect } from "react";
import { GUIDE_TEXT, type GuideState } from "../../lib/radio/guide";
import { hauntedMessage, type HauntedCode } from "../../lib/radio/haunted-messages";

/**
 * Wisp, the ghost guide (Req 9.1 to 9.8). The bubble never blocks controls: the wrapper has
 * pointer-events: none and only Wisp's own buttons take input.
 */
export function GhostGuide({
  guide,
  condition,
  onDismiss,
  onEscape,
  onAskWisp,
}: {
  guide: GuideState;
  condition?: HauntedCode;
  onDismiss: () => void;
  onEscape: () => void;
  onAskWisp: () => void;
}) {
  const step = guide.step;
  useEffect(() => {
    if (!step) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onEscape();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [step, onEscape]);

  const msg = condition ? hauntedMessage(condition) : undefined;
  return (
    <aside className="wisp" aria-label="Wisp, the station ghost" data-guide-step={step ?? "none"}>
      <div className="wisp__figure" aria-hidden="true">
        <svg viewBox="0 0 64 72" width="64" height="72">
          <path className="wisp__body" d="M32 4C17 4 8 15 8 30v34l8-6 8 6 8-6 8 6 8-6 8 6V30C56 15 47 4 32 4z" />
          <ellipse className="wisp__eye" cx="24" cy="30" rx="4" ry="5.5" />
          <ellipse className="wisp__eye" cx="40" cy="30" rx="4" ry="5.5" />
          <path className="wisp__mouth" d="M26 44q6 5 12 0" fill="none" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      </div>
      <div className="wisp__talk">
        {step ? (
          <div className="wisp__bubble" role="note">
            <p>{GUIDE_TEXT[step]}</p>
            <button type="button" className="btn btn--small" onClick={onDismiss}>
              Got it, Wisp
            </button>
          </div>
        ) : null}
        {msg ? (
          <p className="wisp__comment" data-condition={msg.code}>
            <strong>{msg.opening}</strong> {msg.plain}
          </p>
        ) : null}
        <button type="button" className="btn btn--small wisp__ask" onClick={onAskWisp}>
          Ask Wisp
        </button>
      </div>
    </aside>
  );
}
