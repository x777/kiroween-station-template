// Reject_Reason_Vocabulary (Req 5.1, 5.9, 5.11). The only module that defines reject codes and texts.

export type RejectReason =
  | "malformed_request"
  | "name_missing"
  | "name_too_long"
  | "name_disallowed"
  | "message_too_long"
  | "message_disallowed"
  | "not_in_catalog"
  | "off_block"
  | "rate_limited"
  | "queue_full"
  | "expired"
  | "read_failed";

export const REJECT_REASONS: readonly RejectReason[] = [
  "malformed_request",
  "name_missing",
  "name_too_long",
  "name_disallowed",
  "message_too_long",
  "message_disallowed",
  "not_in_catalog",
  "off_block",
  "rate_limited",
  "queue_full",
  "expired",
  "read_failed",
];

/** The off_block text in two parts, so the show the record airs in can be named between them. */
const OFF_BLOCK = ["That record belongs to another programme.", "Pick one from the current show."] as const;

/** Fixed English in the Station voice. Names the cause, never blames the listener (Req 5.11). */
export const REJECT_REASON_TEXT: Readonly<Record<RejectReason, string>> = Object.freeze({
  malformed_request: "The request slip arrived smudged and the station could not read it. Please fill it in again.",
  name_missing: "The slip has no name on it. The host needs something to call you on air.",
  name_too_long: "That name runs off the edge of the slip. Names fit up to 32 characters.",
  name_disallowed: "The host cannot read that name on air. Plain names only: no links, numbers or markup.",
  message_too_long: "The dedication runs off the edge of the slip. Dedications fit up to 200 characters.",
  message_disallowed: "The host cannot read that dedication on air. Plain words only: no links, numbers, brands or markup.",
  not_in_catalog: "That song is not in the station's record library tonight. Pick another from the list.",
  off_block: OFF_BLOCK.join(" "),
  rate_limited: "The request line is holding your earlier slips. Wait for one to air, then send another.",
  queue_full: "Every hook on the request board is taken right now. Try again in a little while.",
  expired: "The night moved on before a slot opened for this one. The slip has been filed away.",
  read_failed: "The host could not find the words for this one on air. The slip has been filed away.",
});

/** The text of a reason; off_block also names the show the record airs in (a show label) when it is known. */
export function rejectReasonText(reason: RejectReason, airsIn?: string): string {
  if (reason !== "off_block" || !airsIn) return REJECT_REASON_TEXT[reason];
  return `${OFF_BLOCK[0]} It airs in ${airsIn}. ${OFF_BLOCK[1]}`;
}

export function isRejectReason(x: unknown): x is RejectReason {
  return typeof x === "string" && (REJECT_REASONS as readonly string[]).includes(x);
}
