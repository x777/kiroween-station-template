// Station lines files (station-template design, "Station lines file"; Req 6.4, 14.6, 15.3): the owner-written tips,
// shout-outs and history notes that a `lines` segment kind reads verbatim. Pure: the loader hands in parsed JSON.
import type { StationLine, StationLinesFile } from "./schema";

export type LinesFileResult = { ok: true; file: StationLinesFile } | { ok: false; errors: string[] };

type Obj = Record<string, unknown>;

const LINE_KEYS: readonly (keyof StationLine)[] = ["id", "text", "verifiedBy", "verifiedOn", "sourceUrl"];
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);
const get = (o: Obj, key: string): unknown => (Object.prototype.hasOwnProperty.call(o, key) ? o[key] : undefined);
const isText = (x: unknown): x is string => typeof x === "string" && x.trim() !== "";

/** A real calendar date written YYYY-MM-DD. */
function isDate(text: string): boolean {
  const m = DATE_RE.exec(text);
  if (!m) return false;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date(ms).toISOString().slice(0, 10) === text;
}

function isWebUrl(text: string): boolean {
  try {
    const u = new URL(text);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

/** Validate a lines file. Never throws; each error names its field inside the file, such as `lines[2].verifiedOn`. */
export function parseStationLines(json: unknown): LinesFileResult {
  if (!isObj(json)) return { ok: false, errors: ["must be a JSON object with a `lines` list"] };
  const errors: string[] = [];
  for (const key of Object.keys(json)) if (key !== "lines") errors.push(`${key}: is not a field of a lines file; use lines`);
  const raw = get(json, "lines");
  if (!Array.isArray(raw)) return { ok: false, errors: [...errors, "lines: must be a list of lines"] };

  const lines: StationLine[] = [];
  const firstId = new Map<string, number>();
  for (let i = 0; i < raw.length; i++) {
    const at = `lines[${i}]`;
    const o = raw[i];
    if (!isObj(o)) {
      errors.push(`${at}: must be an object with an id and a text`);
      continue;
    }
    for (const key of Object.keys(o)) {
      if (!(LINE_KEYS as readonly string[]).includes(key)) errors.push(`${at}.${key}: is not a field of a line; use ${LINE_KEYS.join(", ")}`);
    }
    const id = get(o, "id");
    const text = get(o, "text");
    if (!isText(id)) errors.push(`${at}.id: must be a non-empty string`);
    else if (firstId.has(id)) errors.push(`${at}.id: "${id}" duplicates lines[${firstId.get(id)}].id; each line needs a unique id`);
    else firstId.set(id, i);
    if (!isText(text)) errors.push(`${at}.text: must be a non-empty string`);

    const line: StationLine = { id: id as string, text: text as string };
    const verifiedBy = get(o, "verifiedBy");
    if (verifiedBy !== undefined) {
      if (isText(verifiedBy)) line.verifiedBy = verifiedBy;
      else errors.push(`${at}.verifiedBy: must be a non-empty string, the owner who checked the line`);
    }
    const verifiedOn = get(o, "verifiedOn");
    if (verifiedOn !== undefined) {
      if (typeof verifiedOn === "string" && isDate(verifiedOn)) line.verifiedOn = verifiedOn;
      else errors.push(`${at}.verifiedOn: must be the date the line was checked, written YYYY-MM-DD`);
    }
    const sourceUrl = get(o, "sourceUrl");
    if (sourceUrl !== undefined) {
      if (typeof sourceUrl === "string" && isWebUrl(sourceUrl)) line.sourceUrl = sourceUrl;
      else errors.push(`${at}.sourceUrl: must be an http or https URL of the page the fact was checked against`);
    }
    lines.push(line);
  }
  return errors.length ? { ok: false, errors } : { ok: true, file: { lines } };
}
