// Baseline verify with fake Vitest JSON reports (station-template Req 17.3, 17.4).
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { captureBaseline, checkMoves, main, mapPath, readReport, verifyBaseline } from "./verify.mjs";

type Io = Parameters<typeof main>[1];
type Status = "passed" | "failed" | "skipped" | "todo" | "pending";

const ROOT = resolve(tmpdir(), "baseline-verify-repo");
const posix = (p: string) => p.replace(/\\/g, "/");

/** A Vitest JSON report: absolute POSIX file names, as Vitest writes them on every platform. */
function vitestReport(files: Record<string, [string, Status][]>, root = ROOT) {
  return JSON.stringify({
    startTime: Date.UTC(2026, 11, 3, 2, 39),
    testResults: Object.entries(files).map(([file, tests]) => ({
      name: posix(join(root, file)),
      status: tests.some(([, s]) => s === "failed") ? "failed" : "passed",
      message: "",
      assertionResults: tests.map(([fullName, status]) => ({ fullName, status, title: fullName.split(" ").pop() })),
    })),
  });
}

const baselineOf = (tests: [string, string][]) =>
  JSON.stringify({ capturedOn: "2026-12-03", tests: tests.map(([file, fullName]) => ({ file, fullName })) });

/** In-memory repo: paths are resolved against ROOT, output lines are collected. */
function fakeRepo(files: Record<string, string>) {
  const store = new Map(Object.entries(files).map(([path, text]) => [resolve(ROOT, path), text]));
  const out: string[] = [];
  const err: string[] = [];
  const io: Io = {
    root: ROOT,
    exists: (path) => store.has(path),
    readText: (path) => {
      const text = store.get(path);
      if (text === undefined) throw new Error(`ENOENT: ${path}`);
      return text;
    },
    writeText: (path, text) => void store.set(path, text),
    log: (line) => void out.push(line),
    error: (line) => void err.push(line),
    today: () => "2026-12-03",
  };
  const run = (...argv: string[]) => ({ code: main(argv, io), out: out.join("\n"), err: err.join("\n") });
  return { run, store };
}

const CLOCK = "src/lib/clock/station-clock.test.ts";
const PRNG = "src/lib/scheduler/prng.test.ts";
const BASELINE: [string, string][] = [
  [CLOCK, "StationClock reads server time"],
  [CLOCK, "StationClock keeps the min-RTT sample"],
  [PRNG, "prng is deterministic"],
];

function verify(report: string, moves = "[]", baseline = baselineOf(BASELINE)) {
  return fakeRepo({
    "test-results/vitest.json": report,
    "scripts/test-baseline/baseline.json": baseline,
    "scripts/test-baseline/moves.json": moves,
  }).run();
}

describe("verify.mjs (test:baseline)", () => {
  it("all pass: exits 0 and prints found and passed against the baseline plus the tests outside it", () => {
    const r = verify(
      vitestReport({
        [CLOCK]: [
          ["StationClock reads server time", "passed"],
          ["StationClock keeps the min-RTT sample", "passed"],
        ],
        [PRNG]: [
          ["prng is deterministic", "passed"],
          ["prng is new", "passed"],
        ],
        "scripts/new.test.ts": [["a new test", "passed"]],
      }),
    );
    expect(r.code).toBe(0);
    expect(r.err).toBe("");
    expect(r.out).toContain("3 of 3 baseline tests found and passed; 2 tests outside the baseline");
  });

  it("one missing: exits 1 and prints the test with its baseline and mapped path", () => {
    const r = verify(
      vitestReport({
        [CLOCK]: [["StationClock reads server time", "passed"]],
        [PRNG]: [["prng is deterministic", "passed"]],
      }),
    );
    expect(r.code).toBe(1);
    expect(r.err).toContain("FAILED, 2 of 3 baseline tests found, 2 passed");
    expect(r.err).toContain(`missing: "StationClock keeps the min-RTT sample"; baseline file ${CLOCK}, mapped file ${CLOCK}`);
  });

  it.each<Status>(["skipped", "todo", "failed"])("one %s: exits 1 and names the status and both paths", (status) => {
    const r = verify(
      vitestReport({
        [CLOCK]: [
          ["StationClock reads server time", "passed"],
          ["StationClock keeps the min-RTT sample", "passed"],
        ],
        [PRNG]: [["prng is deterministic", status]],
      }),
    );
    expect(r.code).toBe(1);
    expect(r.err).toContain("FAILED, 3 of 3 baseline tests found, 2 passed");
    expect(r.err).toContain(`${status}: "prng is deterministic"; baseline file ${PRNG}, mapped file ${PRNG}`);
  });

  it("one renamed through a moves.json row: the moved file is found; without the row it is missing", () => {
    const moved = "packages/station-core/src/lib/clock/station-clock.test.ts";
    const report = vitestReport({
      [moved]: [
        ["StationClock reads server time", "passed"],
        ["StationClock keeps the min-RTT sample", "passed"],
      ],
      [PRNG]: [["prng is deterministic", "passed"]],
    });
    const folderRow = JSON.stringify([{ from: "src/lib/clock/", to: "packages/station-core/src/lib/clock/" }]);
    expect(verify(report, folderRow).code).toBe(0);
    const fileRow = JSON.stringify([{ from: CLOCK, to: moved }]);
    expect(verify(report, fileRow).code).toBe(0);

    const r = verify(report);
    expect(r.code).toBe(1);
    expect(r.err).toContain(`missing: "StationClock reads server time"; baseline file ${CLOCK}, mapped file ${CLOCK}`);
    expect(r.err).toContain("append a { \"from\", \"to\" } row to scripts/test-baseline/moves.json");
  });

  it("a moved test that fails prints its old and its mapped path", () => {
    const moved = "packages/station-core/src/lib/scheduler/prng.test.ts";
    const r = verify(
      vitestReport({
        [CLOCK]: [
          ["StationClock reads server time", "passed"],
          ["StationClock keeps the min-RTT sample", "passed"],
        ],
        [moved]: [["prng is deterministic", "failed"]],
      }),
      JSON.stringify([{ from: "src/lib/scheduler/", to: "packages/station-core/src/lib/scheduler/" }]),
    );
    expect(r.code).toBe(1);
    expect(r.err).toContain(`failed: "prng is deterministic"; baseline file ${PRNG}, mapped file ${moved}`);
  });

  it("duplicate it.each titles: N baseline rows with one name need N passed results in that file", () => {
    const each = "src/lib/providers/tts/providers.test.ts";
    const name = "createTtsProvider falls back to the mock for { TTS_PROVIDER: 'cloudflare', …(3) }";
    const baseline = baselineOf([
      [each, name],
      [each, name],
    ]);
    expect(verify(vitestReport({ [each]: [[name, "passed"], [name, "passed"]] }), "[]", baseline).code).toBe(0);

    const lost = verify(vitestReport({ [each]: [[name, "passed"]] }), "[]", baseline);
    expect(lost.code).toBe(1);
    expect(lost.err).toContain(`missing: "${name}" (1 of 2 tests with this name); baseline file ${each}, mapped file ${each}`);

    const skippedRow = verify(vitestReport({ [each]: [[name, "passed"], [name, "skipped"]] }), "[]", baseline);
    expect(skippedRow.code).toBe(1);
    expect(skippedRow.err).toContain(`skipped: "${name}" (1 of 2 tests with this name)`);

    // A same-named test in another file does not stand in for the lost row.
    const elsewhere = verify(vitestReport({ [each]: [[name, "passed"]], "src/other.test.ts": [[name, "passed"]] }), "[]", baseline);
    expect(elsewhere.code).toBe(1);
  });

  it("names the file error when a whole test file failed to load", () => {
    const report = JSON.parse(
      vitestReport({ [CLOCK]: [["StationClock reads server time", "passed"], ["StationClock keeps the min-RTT sample", "passed"]] }),
    ) as { testResults: unknown[] };
    report.testResults.push({ name: posix(join(ROOT, PRNG)), status: "failed", message: "Cannot find module './prng'\n  at x", assertionResults: [] });
    const r = verify(JSON.stringify(report));
    expect(r.code).toBe(1);
    expect(r.err).toContain(`missing: "prng is deterministic"; baseline file ${PRNG}, mapped file ${PRNG}; the file failed: Cannot find module './prng'`);
  });

  it("fails with a hint when the report, the baseline or moves.json is missing or malformed", () => {
    const noReport = fakeRepo({ "scripts/test-baseline/baseline.json": baselineOf(BASELINE), "scripts/test-baseline/moves.json": "[]" }).run();
    expect(noReport.code).toBe(1);
    expect(noReport.err).toContain("test-results/vitest.json not found. Run the full `npm test` first");

    const report = vitestReport({ [PRNG]: [["prng is deterministic", "passed"]] });
    expect(fakeRepo({ "test-results/vitest.json": report, "scripts/test-baseline/moves.json": "[]" }).run().err).toContain(
      "scripts/test-baseline/baseline.json not found",
    );
    expect(verify(report, '[{ "from": "src/lib/", "to": "packages/station-core/src/lib" }]').err).toContain(
      'row 0: "from" and "to" must both end in "/"',
    );
    expect(verify("{}").err).toContain("is not a Vitest JSON report");
    expect(verify(report, "[]", "{ not json").err).toContain("baseline.json is not valid JSON");
  });
});

describe("verify.mjs --capture", () => {
  it("writes { capturedOn, tests } with repo-relative POSIX paths, files sorted, report order kept", () => {
    const repo = fakeRepo({
      "test-results/vitest.json": vitestReport({
        [PRNG]: [["prng b", "passed"], ["prng a", "passed"]],
        "app/api/time/route.test.ts": [["GET /api/time returns ms", "passed"]],
      }),
    });
    const r = repo.run("--capture");
    expect(r.code).toBe(0);
    expect(r.out).toContain("captured 3 tests from 2 files into scripts/test-baseline/baseline.json");
    const written = JSON.parse(repo.store.get(resolve(ROOT, "scripts/test-baseline/baseline.json")) ?? "") as unknown;
    expect(written).toEqual({
      capturedOn: "2026-12-03",
      tests: [
        { file: "app/api/time/route.test.ts", fullName: "GET /api/time returns ms" },
        { file: PRNG, fullName: "prng b" },
        { file: PRNG, fullName: "prng a" },
      ],
    });
    // The frozen baseline is never overwritten by accident.
    const again = repo.run("--capture");
    expect(again.code).toBe(1);
    expect(again.err).toContain("already exists and the baseline is frozen");
  });

  it("refuses to capture a report with a skipped, todo or failing test", () => {
    for (const status of ["skipped", "todo", "failed"] as const) {
      const r = fakeRepo({ "test-results/vitest.json": vitestReport({ [PRNG]: [["prng a", "passed"], ["prng b", status]] }) }).run("--capture", "--out", "tmp/b.json");
      expect(r.code).toBe(1);
      expect(r.err).toContain(`${status}: "prng b" in ${PRNG}`);
    }
  });
});

describe("verify.mjs helpers", () => {
  it("mapPath applies the moves in order, so a file that moved twice follows both rows", () => {
    const moves = [
      { from: "app/", to: "apps/godwoken-air/app/" },
      { from: "src/lib/clock/", to: "packages/station-core/src/lib/clock/" },
      { from: "apps/godwoken-air/app/api/", to: "apps/godwoken-air/app/routes/" },
    ];
    expect(mapPath("app/api/time/route.test.ts", moves)).toBe("apps/godwoken-air/app/routes/time/route.test.ts");
    expect(mapPath("src/lib/clock/a.test.ts", moves)).toBe("packages/station-core/src/lib/clock/a.test.ts");
    expect(mapPath("src/lib/clockwork/a.test.ts", moves)).toBe("src/lib/clockwork/a.test.ts");
    expect(mapPath("scripts/x.test.ts", [{ from: "scripts/x.test.ts", to: "scripts/y.test.ts" }])).toBe("scripts/y.test.ts");
  });

  it("checkMoves accepts [] and folder or file rows, and rejects rows it cannot apply", () => {
    expect(checkMoves([])).toEqual([]);
    expect(checkMoves([{ from: "a/", to: "b/" }, { from: "a.test.ts", to: "b.test.ts" }])).toEqual([]);
    expect(checkMoves({})).toHaveLength(1);
    expect(checkMoves([{ from: "a/" }, { from: "a\\b/", to: "c/" }])).toHaveLength(2);
  });

  it("readReport, verifyBaseline and captureBaseline agree on one report", () => {
    const report = readReport(JSON.parse(vitestReport({ [PRNG]: [["prng is deterministic", "passed"]] })), ROOT);
    if (!report) throw new Error("expected a Vitest JSON report");
    expect(report.tests).toEqual([{ file: PRNG, fullName: "prng is deterministic", status: "passed" }]);
    const { baseline, problems } = captureBaseline(report, "2026-12-03");
    expect(problems).toEqual([]);
    expect(verifyBaseline({ baseline, moves: [], report })).toMatchObject({ problems: [], total: 1, found: 1, passed: 1, outside: 0 });
  });
});

describe("verify.mjs as a command", () => {
  const script = fileURLToPath(new URL("./verify.mjs", import.meta.url));
  const repoRoot = fileURLToPath(new URL("../../", import.meta.url));

  it("exits 0 when the baseline passes and 1 when a test is missing", () => {
    const dir = mkdtempSync(join(tmpdir(), "baseline-verify-"));
    try {
      const reportPath = join(dir, "vitest.json");
      const baselinePath = join(dir, "baseline.json");
      const movesPath = join(dir, "moves.json");
      writeFileSync(baselinePath, baselineOf(BASELINE));
      writeFileSync(movesPath, "[]");
      const run = () => spawnSync(process.execPath, [script, "--report", reportPath, "--baseline", baselinePath, "--moves", movesPath], { encoding: "utf8" });

      const all: Record<string, [string, Status][]> = {
        [CLOCK]: [
          ["StationClock reads server time", "passed"],
          ["StationClock keeps the min-RTT sample", "passed"],
        ],
        [PRNG]: [["prng is deterministic", "passed"]],
      };
      writeFileSync(reportPath, vitestReport(all, repoRoot));
      const ok = run();
      expect(ok.status).toBe(0);
      expect(ok.stdout).toContain("3 of 3 baseline tests found and passed");

      writeFileSync(reportPath, vitestReport({ [PRNG]: [["prng is deterministic", "passed"]] }, repoRoot));
      const bad = run();
      expect(bad.status).toBe(1);
      expect(bad.stderr).toContain(`missing: "StationClock reads server time"; baseline file ${CLOCK}, mapped file ${CLOCK}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
