// How Kiro Community Radio uses the name Kiro, and where its tips come from (station-template task 12.5; Req 15.3, 15.4,
// 15.6): plain text only, with the unofficial-station disclaimer, and no mix-up with a real station.
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import config from "../station.config";
import kiroTips from "../content/dj/lines/kiro-tips.json";
import { station } from "./station";

const app = new URL("../", import.meta.url);
const SKIPPED = new Set(["node_modules", ".next", ".gitkeep"]);
/** Every file of the app, as a path inside it. */
const files = (dir = ""): string[] =>
  readdirSync(new URL(dir, app), { withFileTypes: true }).flatMap((e) =>
    SKIPPED.has(e.name) ? [] : e.isDirectory() ? files(`${dir}${e.name}/`) : [`${dir}${e.name}`],
  );
const texts = (value: unknown): string[] =>
  typeof value === "string" ? [value] : value && typeof value === "object" ? Object.values(value).flatMap(texts) : [];

const contentFiles = files("content/").filter((f) => /\.(json|md)$/.test(f));
/** Everything the station says or shows, by where it stands. */
const copy: [string, string][] = [
  ["station.config.ts", texts(config).join("\n")],
  ...contentFiles.map((f): [string, string] => [f, readFileSync(new URL(f, app), "utf8")]),
];

describe("the name Kiro", () => {
  it("appears only as text: the app holds no image, icon or logo file", () => {
    expect(files().length).toBeGreaterThan(10);
    expect(files().filter((f) => /\.(svg|png|jpe?g|gif|webp|avif|ico|bmp)$/i.test(f) || /logo|mascot|brand/i.test(f))).toEqual([]);
    expect(readFileSync(new URL("app/skin.css", app), "utf8")).not.toMatch(/url\(/);
  });

  it("comes with the unofficial-station disclaimer on every page", () => {
    expect(config.site.disclaimer).toMatch(/unofficial/i);
    expect(config.site.disclaimer).toMatch(/not affiliated with or endorsed by Kiro or Amazon Web Services/);
    expect(readFileSync(new URL("app/layout.tsx", app), "utf8")).toContain("site.disclaimer");
  });

  it("is never written as call letters, and the station stays off 97.3", () => {
    for (const [name, text] of copy) {
      expect(text, name).not.toMatch(/KIRO/);
      expect(text, name).not.toMatch(/97\.3/);
    }
    expect(Math.abs(config.dial.station - 973)).toBeGreaterThan(config.dial.lockOnHalfWidth);
  });

  it("is not capitalised by the skin: the dial, which the core's radio.css prints in capitals, keeps its case", () => {
    const css = readFileSync(new URL("app/skin.css", app), "utf8");
    const rule = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find((m) => m[1]!.includes(".dial__station"));
    expect(rule?.[2]).toContain("text-transform: none");
  });
});

describe("Kiro tips", () => {
  it("each name the kiro.dev docs page they were checked against", () => {
    const pages = ["specs", "hooks", "steering", "mcp", "powers"].map((p) => `https://kiro.dev/docs/${p}/`);
    expect(new Set(kiroTips.lines.map((l) => l.sourceUrl))).toEqual(new Set(pages));
  });

  it("reach the air only when the owner has checked them", () => {
    const checked = (kiroTips.lines as { text: string; verifiedBy?: string; verifiedOn?: string }[]).filter((l) => l.verifiedBy && l.verifiedOn);
    const aired = station.program.base.segments.segments.filter((s) => s.kind === "tip");
    for (const s of aired) expect(checked.some((l) => s.text.includes(l.text)), s.segmentId).toBe(true);
    expect(aired.length > 0).toBe(checked.length > 0);
  });
});
