"use client";
import { useId, useState, type FormEvent } from "react";
import { hauntedMessage, type NoticeTexts } from "../../lib/radio/notices";
import { remaining } from "../../lib/radio/request-slip";
import { DEDICATION_MAX, DISPLAY_NAME_MAX } from "../../lib/requests/constants";
import type { SlipForm, SlipView } from "./request-slip-controller";

const EMPTY: SlipForm = { trackFile: "", displayName: "", dedication: "" };

function minutesText(m: number): string {
  return m <= 0 ? "any moment now" : m === 1 ? "in about a minute" : `in about ${m} minutes`;
}

/**
 * The request slip (Req 11). All status text is visible; data-request-status exposes it to automation. Its notices
 * are skin.copy.notices and its send button reads skin.copy.labels.send of the station config (station-template
 * tasks 9.10 and 9.12).
 */
export function RequestSlip({
  view,
  notices,
  sendLabel = "Send the slip",
  onSubmit,
  onRetryCatalog,
}: {
  view?: SlipView;
  notices: NoticeTexts;
  sendLabel?: string;
  onSubmit: (f: SlipForm) => Promise<boolean>;
  onRetryCatalog: () => void;
}) {
  const [form, setForm] = useState<SlipForm>(EMPTY);
  const id = useId();

  const catalog = view?.catalog ?? [];
  const catalogState = view?.catalogState ?? "loading";
  const submitting = view?.submitting ?? false;
  const d = view?.display;
  const status = d?.status;
  const canSubmit = !submitting && form.trackFile !== "" && form.displayName.trim() !== "";

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    // Clear only after an accepted submission; network and retry-later keep the values (Req 11.12, 11.13).
    void onSubmit(form).then((accepted) => {
      if (accepted) setForm(EMPTY);
    });
  };
  const msg = d?.message ? hauntedMessage(d.message, notices) : undefined;

  return (
    <section className="slip" aria-labelledby={`${id}-title`} data-request-status={status ?? "none"}>
      <h2 id={`${id}-title`} className="slip__title">
        Request slip
      </h2>
      <form onSubmit={submit} noValidate>
        <label htmlFor={`${id}-track`}>Song</label>
        <select
          id={`${id}-track`}
          value={form.trackFile}
          onChange={(e) => setForm({ ...form, trackFile: e.target.value })}
          disabled={catalogState !== "ready" || catalog.length === 0}
        >
          <option value="">{catalogState === "loading" ? "Opening the record crate…" : catalog.length ? "Pick a record" : "No records to pick"}</option>
          {catalog.map((t) => (
            <option key={t.file} value={t.file}>
              {t.title} — {t.artist}
            </option>
          ))}
        </select>
        {catalogState === "error" ? (
          <div className="slip__retry">
            <p>{hauntedMessage("request-network", notices).opening} The record list did not arrive.</p>
            <button type="button" className="btn btn--small" onClick={onRetryCatalog}>
              Try the list again
            </button>
          </div>
        ) : null}

        <label htmlFor={`${id}-name`}>Your name on air</label>
        <input
          id={`${id}-name`}
          type="text"
          autoComplete="nickname"
          maxLength={DISPLAY_NAME_MAX}
          value={form.displayName}
          onChange={(e) => setForm({ ...form, displayName: e.target.value })}
          aria-describedby={`${id}-name-left`}
        />
        <span id={`${id}-name-left`} className="slip__count">
          {remaining(form.displayName, DISPLAY_NAME_MAX)} characters left
        </span>

        <label htmlFor={`${id}-ded`}>Dedication (optional)</label>
        <textarea
          id={`${id}-ded`}
          rows={3}
          maxLength={DEDICATION_MAX}
          value={form.dedication}
          onChange={(e) => setForm({ ...form, dedication: e.target.value })}
          aria-describedby={`${id}-ded-left`}
        />
        <span id={`${id}-ded-left`} className="slip__count">
          {remaining(form.dedication, DEDICATION_MAX)} characters left
        </span>

        <button type="submit" className="btn btn--primary slip__send" disabled={!canSubmit}>
          {submitting ? "Sending…" : sendLabel}
        </button>
      </form>

      <div className="slip__status" aria-live="polite">
        {d?.statusText ? (
          <p className="slip__line">
            <span className="slip__stamp">{d.statusText}</span>
            {d.trackTitle ? <span> · {d.trackTitle}</span> : null}
            {status === "scheduled" && d.minutesUntil !== undefined ? <span> · {minutesText(d.minutesUntil)}</span> : null}
          </p>
        ) : null}
        {d?.reasonText ? <p className="slip__reason">{d.reasonText}</p> : null}
        {msg ? (
          <p className="slip__message" data-condition={msg.code}>
            <strong>{msg.opening}</strong> {msg.plain}
          </p>
        ) : null}
      </div>
    </section>
  );
}
