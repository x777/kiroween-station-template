"use client";
import { useEffect } from "react";
import { guideStepText, type GuideCopy, type GuideState } from "../../lib/radio/guide";
import { hauntedMessage, type HauntedCode, type NoticeTexts } from "../../lib/radio/notices";

/**
 * The station's listener guide (Req 9.1 to 9.8). Its name and the text of each step are skin.copy.guide, and its
 * comments are skin.copy.notices (station-template task 9.10). The bubble never blocks controls: the wrapper has
 * pointer-events: none and only the guide's own buttons take input.
 */
export function GhostGuide({
  guide,
  copy,
  notices,
  condition,
  onDismiss,
  onEscape,
  onAskWisp,
}: {
  guide: GuideState;
  copy: GuideCopy;
  notices: NoticeTexts;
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

  const msg = condition ? hauntedMessage(condition, notices) : undefined;
  return (
    <aside className="wisp" aria-label={`${copy.name}, the station guide`} data-guide-step={step ?? "none"}>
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
            <p>{guideStepText(copy, step)}</p>
            <button type="button" className="btn btn--small" onClick={onDismiss}>
              {`Got it, ${copy.name}`}
            </button>
          </div>
        ) : null}
        {msg ? (
          <p className="wisp__comment" data-condition={msg.code}>
            <strong>{msg.opening}</strong> {msg.plain}
          </p>
        ) : null}
        <button type="button" className="btn btn--small wisp__ask" onClick={onAskWisp}>
          {`Ask ${copy.name}`}
        </button>
      </div>
    </aside>
  );
}
