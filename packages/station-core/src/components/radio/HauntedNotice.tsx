import { hauntedMessage, type HauntedCode, type NoticeTexts } from "../../lib/radio/notices";

/** Visible failure notice in the station's words, skin.copy.notices; the icon is decoration (Req 7.7, 7.9, 8.6). */
export function HauntedNotice({ code, notices, onRetune, subtle }: { code: HauntedCode; notices: NoticeTexts; onRetune?: () => void; subtle?: boolean }) {
  const msg = hauntedMessage(code, notices);
  return (
    <div className={`notice${subtle ? " notice--subtle" : ""}`} data-condition={code} role={code === "unknown" ? "alert" : undefined}>
      <svg className="notice__icon" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
        <path d="M10 2c-3.6 0-6 2.7-6 6.2V17l2-1.4 2 1.4 2-1.4 2 1.4 2-1.4 2 1.4V8.2C16 4.7 13.6 2 10 2z" />
        <circle cx="7.6" cy="8.4" r="1.1" className="notice__eye" />
        <circle cx="12.4" cy="8.4" r="1.1" className="notice__eye" />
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
