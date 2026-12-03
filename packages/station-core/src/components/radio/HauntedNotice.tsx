import { hauntedMessage, type HauntedCode, type NoticeTexts } from "../../lib/radio/notices";

/** Visible failure notice in the station's words, skin.copy.notices; the icon is decoration (Req 7.7, 7.9, 8.6). */
export function HauntedNotice({ code, notices, onRetune, subtle }: { code: HauntedCode; notices: NoticeTexts; onRetune?: () => void; subtle?: boolean }) {
  const msg = hauntedMessage(code, notices);
  return (
    <div className={`notice${subtle ? " notice--subtle" : ""}`} data-condition={code} role={code === "unknown" ? "alert" : undefined}>
      <svg className="notice__icon" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
        <circle cx="10" cy="10" r="8" />
        <path d="M10 5.5v5M10 14v.2" />
      </svg>
      <p className="notice__text">
        <strong>{msg.opening}</strong> {msg.plain}
      </p>
      {code === "unknown" && onRetune ? (
        <button type="button" className="btn" onClick={onRetune}>
          Retune
        </button>
      ) : null}
    </div>
  );
}
