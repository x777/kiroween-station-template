#!/usr/bin/env node
// Baseline_Test_Set check (station-template Req 17.3, 17.4).
//
// Verify (default): every test in baseline.json, its file mapped through moves.json, must have a
// passed result with the same fullName in the Vitest JSON report that the last `npm test` wrote.
// Capture (--capture): write baseline.json from that report; every test in it must have passed.
//
// Usage:
//   node scripts/test-baseline/verify.mjs [--report <file>] [--baseline <file>] [--moves <file>]
//   node scripts/test-baseline/verify.mjs --capture [--report <file>] [--out <file>] [--force]
// Paths are relative to the repo root. Exit code 0 = OK, 1 = problems (printed to stderr).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_REPORT = "test-results/vitest.json";
export const DEFAULT_BASELINE = "scripts/test-baseline/baseline.json";
export const DEFAULT_MOVES = "scripts/test-baseline/moves.json";

const USAGE = [
  "Usage: node scripts/test-baseline/verify.mjs [--report <file>] [--baseline <file>] [--moves <file>]",
  "       node scripts/test-baseline/verify.mjs --capture [--report <file>] [--out <file>] [--force]",
].join("\n");

/** @typedef {{ file: string, fullName: string }} BaselineTest */
/** @typedef {{ capturedOn: string, tests: BaselineTest[] }} BaselineFile */
/** @typedef {{ from: string, to: string }} MoveRow */
/** @typedef {{ file: string, fullName: string, status: string }} ReportTest */
/** @typedef {{ file: string, status: string, message: string }} ReportFile */
/** @typedef {{ tests: ReportTest[], files: ReportFile[], startTime?: number }} Report */
/**
 * @typedef {{
 *   root: string,
 *   exists: (path: string) => boolean,
 *   readText: (path: string) => string,
 *   writeText: (path: string, text: string) => void,
 *   log: (line: string) => void,
 *   error: (line: string) => void,
 *   today: () => string,
 * }} VerifyIo
 */

/** @param {string} p */
export const toPosix = (p) => p.replace(/\\/g, "/");

/** @param {string} text */
const firstLine = (text) => text.split(/\r?\n/, 1)[0] ?? "";

/**
 * Map a repo-relative path through the moves, applied in order, so a file that moved twice follows
 * both rows. A `from` ending in "/" maps a folder prefix; any other `from` maps exactly one file.
 * @param {string} file
 * @param {MoveRow[]} moves
 */
export function mapPath(file, moves) {
  let path = file;
  for (const { from, to } of moves) {
    if (from.endsWith("/") ? path.startsWith(from) : path === from) path = to + path.slice(from.length);
  }
  return path;
}

/**
 * @param {unknown} moves parsed moves.json
 * @returns {string[]} problems (empty when every row is usable)
 */
export function checkMoves(moves) {
  if (!Array.isArray(moves)) return ["must be a JSON array of { \"from\", \"to\" } rows"];
  /** @type {string[]} */
  const problems = [];
  moves.forEach((row, i) => {
    const { from, to } = row ?? {};
    if (typeof from !== "string" || typeof to !== "string" || !from || !to) {
      problems.push(`row ${i}: needs non-empty "from" and "to" strings`);
    } else if (from.includes("\\") || to.includes("\\")) {
      problems.push(`row ${i}: write paths with "/"`);
    } else if (from.endsWith("/") !== to.endsWith("/")) {
      problems.push(`row ${i}: "from" and "to" must both end in "/" (a folder) or neither (a file)`);
    }
  });
  return problems;
}

/**
 * @param {unknown} baseline parsed baseline.json
 * @returns {string[]} problems (empty when it has the BaselineFile shape)
 */
export function checkBaselineShape(baseline) {
  const b = /** @type {{ capturedOn?: unknown, tests?: unknown }} */ (baseline ?? {});
  if (typeof b.capturedOn !== "string" || !Array.isArray(b.tests)) {
    return ['must be { "capturedOn": "YYYY-MM-DD", "tests": [{ "file", "fullName" }] }'];
  }
  /** @type {string[]} */
  const problems = [];
  b.tests.forEach((t, i) => {
    if (typeof t?.file !== "string" || !t.file || typeof t?.fullName !== "string") {
      problems.push(`tests[${i}]: needs a "file" and a "fullName" string`);
    }
  });
  return problems;
}

/**
 * Read a Vitest JSON report, with test file paths relative to `root` in POSIX form.
 * @param {unknown} json parsed report
 * @param {string} root absolute repo root
 * @returns {Report | null} null when the JSON is not a Vitest JSON report
 */
export function readReport(json, root) {
  const report = /** @type {{ testResults?: unknown, startTime?: unknown }} */ (json ?? {});
  if (!Array.isArray(report.testResults)) return null;
  /** @type {ReportTest[]} */
  const tests = [];
  /** @type {ReportFile[]} */
  const files = [];
  for (const result of report.testResults) {
    if (typeof result?.name !== "string") continue;
    const file = toPosix(relative(root, result.name));
    files.push({ file, status: String(result.status ?? ""), message: String(result.message ?? "") });
    const assertions = Array.isArray(result.assertionResults) ? result.assertionResults : [];
    for (const a of assertions) tests.push({ file, fullName: String(a?.fullName ?? ""), status: String(a?.status ?? "") });
  }
  return { tests, files, startTime: typeof report.startTime === "number" ? report.startTime : undefined };
}

/** @param {string} file @param {string} fullName */
const keyOf = (file, fullName) => `${file}\u0000${fullName}`;

/**
 * Check every baseline test against the report. Titles are counted per file, so N baseline rows
 * with one name (for example `it.each` rows) need N passed results with that name.
 * @param {{ baseline: BaselineFile, moves: MoveRow[], report: Report }} input
 * @returns {{ problems: string[], total: number, found: number, passed: number, outside: number }}
 */
export function verifyBaseline({ baseline, moves, report }) {
  /** @type {Map<string, { passed: number, other: string[] }>} */
  const results = new Map();
  for (const t of report.tests) {
    const key = keyOf(t.file, t.fullName);
    const r = results.get(key) ?? { passed: 0, other: [] };
    if (t.status === "passed") r.passed++;
    else r.other.push(t.status || "unknown");
    results.set(key, r);
  }

  /** @type {Map<string, { file: string, mapped: string, fullName: string, count: number }>} */
  const expected = new Map();
  for (const t of baseline.tests) {
    const mapped = mapPath(t.file, moves);
    const key = keyOf(mapped, t.fullName);
    const e = expected.get(key) ?? { file: t.file, mapped, fullName: t.fullName, count: 0 };
    e.count++;
    expected.set(key, e);
  }

  const fileErrors = new Map(report.files.filter((f) => f.status === "failed" && f.message).map((f) => [f.file, f.message]));
  /** @type {string[]} */
  const problems = [];
  let found = 0;
  let passed = 0;
  for (const [key, e] of expected) {
    const r = results.get(key) ?? { passed: 0, other: [] };
    const ok = Math.min(r.passed, e.count);
    const seen = Math.min(r.passed + r.other.length, e.count);
    passed += ok;
    found += seen;
    // Name each shortfall: first the statuses the report gave, then the rows it lacks.
    const shortfall = [...r.other.slice(0, e.count - ok), ...Array.from({ length: e.count - seen }, () => "missing")];
    /** @type {Map<string, number>} */
    const byStatus = new Map();
    for (const s of shortfall) byStatus.set(s, (byStatus.get(s) ?? 0) + 1);
    for (const [status, n] of byStatus) {
      const rows = e.count > 1 ? ` (${n} of ${e.count} tests with this name)` : "";
      const fileError = status === "missing" && fileErrors.has(e.mapped) ? `; the file failed: ${firstLine(fileErrors.get(e.mapped) ?? "")}` : "";
      problems.push(`${status}: "${e.fullName}"${rows}; baseline file ${e.file}, mapped file ${e.mapped}${fileError}`);
    }
  }
  return { problems, total: baseline.tests.length, found, passed, outside: report.tests.length - found };
}

/**
 * Build baseline.json from a report: files in code-unit order, tests in report order within a file.
 * Any test or file that did not pass is a problem, so a baseline never holds a skipped or todo test.
 * @param {Report} report
 * @param {string} capturedOn YYYY-MM-DD
 * @returns {{ baseline: BaselineFile, problems: string[] }}
 */
export function captureBaseline(report, capturedOn) {
  const problems = [
    ...report.files
      .filter((f) => f.status !== "passed")
      .map((f) => `${f.file}: the file did not pass${f.message ? ` (${firstLine(f.message)})` : ""}`),
    ...report.tests.filter((t) => t.status !== "passed").map((t) => `${t.status || "unknown"}: "${t.fullName}" in ${t.file}`),
  ];
  if (report.tests.length === 0) problems.push("the report holds no tests");
  const files = [...new Set(report.tests.map((t) => t.file))].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const tests = files.flatMap((file) => report.tests.filter((t) => t.file === file).map((t) => ({ file, fullName: t.fullName })));
  return { baseline: { capturedOn, tests }, problems };
}

/**
 * One test per line, so a diff of two captures reads line by line.
 * @param {BaselineFile} baseline
 */
export function formatBaseline(baseline) {
  const rows = baseline.tests.map((t) => `    { "file": ${JSON.stringify(t.file)}, "fullName": ${JSON.stringify(t.fullName)} }`);
  const tests = rows.length ? `[\n${rows.join(",\n")}\n  ]` : "[]";
  return `{\n  "capturedOn": ${JSON.stringify(baseline.capturedOn)},\n  "tests": ${tests}\n}\n`;
}

/**
 * @param {string[]} argv
 * @returns {{ capture: boolean, force: boolean, help: boolean, report: string, baseline: string, moves: string, out?: string, error?: string }}
 */
export function parseArgs(argv) {
  const args = { capture: false, force: false, help: false, report: DEFAULT_REPORT, baseline: DEFAULT_BASELINE, moves: DEFAULT_MOVES };
  /** @type {string | undefined} */
  let out;
  const valued = new Set(["--report", "--baseline", "--moves", "--out"]);
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? "";
    if (arg === "--capture") args.capture = true;
    else if (arg === "--force") args.force = true;
    else if (arg === "--help" || arg === "-h") args.help = true;
    else {
      const eq = arg.indexOf("=");
      const name = eq > 0 ? arg.slice(0, eq) : arg;
      if (!valued.has(name)) return { ...args, out, error: `unknown argument "${arg}"` };
      const value = eq > 0 ? arg.slice(eq + 1) : argv[++i];
      if (!value) return { ...args, out, error: `${name} needs a file path` };
      if (name === "--out") out = value;
      else args[/** @type {"report" | "baseline" | "moves"} */ (name.slice(2))] = value;
    }
  }
  return { ...args, out };
}

/**
 * @param {VerifyIo} io
 * @param {string} file repo-relative or absolute
 * @returns {{ value: unknown } | { error: string }}
 */
function loadJson(io, file) {
  const path = resolve(io.root, file);
  if (!io.exists(path)) return { error: `${file} not found` };
  try {
    return { value: JSON.parse(io.readText(path).replace(/^\uFEFF/, "")) };
  } catch (err) {
    return { error: `${file} is not valid JSON: ${/** @type {Error} */ (err).message}` };
  }
}

/** @param {Report} report @param {string} file */
const reportLabel = (report, file) =>
  report.startTime === undefined ? `report ${file}` : `report ${file} from ${new Date(report.startTime).toISOString().slice(0, 16).replace("T", " ")} UTC`;

/**
 * @param {string[]} argv arguments after the script path
 * @param {VerifyIo} io
 * @returns {number} exit code
 */
export function main(argv, io) {
  const args = parseArgs(argv);
  if (args.error) {
    io.error(`test:baseline: ${args.error}`);
    io.error(USAGE);
    return 1;
  }
  if (args.help) {
    io.log(USAGE);
    return 0;
  }

  const reportJson = loadJson(io, args.report);
  if ("error" in reportJson) {
    io.error(`test:baseline: ${reportJson.error}. Run the full \`npm test\` first; it writes the report.`);
    return 1;
  }
  const report = readReport(reportJson.value, io.root);
  if (!report) {
    io.error(`test:baseline: ${args.report} is not a Vitest JSON report (no testResults array).`);
    return 1;
  }

  if (args.capture) {
    const out = args.out ?? args.baseline;
    const outPath = resolve(io.root, out);
    if (io.exists(outPath) && !args.force) {
      io.error(`test:baseline: ${out} already exists and the baseline is frozen. Pass --force to overwrite it, or --out <file>.`);
      return 1;
    }
    const { baseline, problems } = captureBaseline(report, io.today());
    if (problems.length) {
      io.error(`test:baseline: cannot capture, ${problems.length} problem(s) in ${args.report}; every test must pass:`);
      for (const p of problems) io.error(`  - ${p}`);
      return 1;
    }
    io.writeText(outPath, formatBaseline(baseline));
    const fileCount = new Set(baseline.tests.map((t) => t.file)).size;
    io.log(`test:baseline: captured ${baseline.tests.length} tests from ${fileCount} files into ${out}.`);
    return 0;
  }

  const baselineJson = loadJson(io, args.baseline);
  if ("error" in baselineJson) {
    io.error(`test:baseline: ${baselineJson.error}. Capture it once with --capture.`);
    return 1;
  }
  const shape = checkBaselineShape(baselineJson.value);
  if (shape.length) {
    io.error(`test:baseline: ${args.baseline} ${shape[0]}`);
    for (const p of shape.slice(1)) io.error(`  - ${p}`);
    return 1;
  }
  const movesJson = loadJson(io, args.moves);
  if ("error" in movesJson) {
    io.error(`test:baseline: ${movesJson.error}. It holds the { "from", "to" } rows of moved tests ([] when nothing moved).`);
    return 1;
  }
  const movesProblems = checkMoves(movesJson.value);
  if (movesProblems.length) {
    io.error(`test:baseline: ${args.moves}:`);
    for (const p of movesProblems) io.error(`  - ${p}`);
    return 1;
  }

  const baseline = /** @type {BaselineFile} */ (baselineJson.value);
  const moves = /** @type {MoveRow[]} */ (movesJson.value);
  const result = verifyBaseline({ baseline, moves, report });
  const label = reportLabel(report, args.report);
  if (result.problems.length) {
    io.error(`test:baseline: FAILED, ${result.found} of ${result.total} baseline tests found, ${result.passed} passed (${label}):`);
    for (const p of result.problems) io.error(`  - ${p}`);
    io.error(
      `Fix: run the full \`npm test\` first. If a test file moved, append a { "from", "to" } row to ${args.moves}. Never delete, skip or rename a baseline test.`,
    );
    return 1;
  }
  const outside = result.outside === 1 ? "1 test" : `${result.outside} tests`;
  io.log(`test:baseline: ${result.passed} of ${result.total} baseline tests found and passed; ${outside} outside the baseline (${label}).`);
  return 0;
}

/**
 * @param {string} root absolute repo root
 * @returns {VerifyIo}
 */
export function nodeIo(root) {
  return {
    root,
    exists: (path) => existsSync(path),
    readText: (path) => readFileSync(path, "utf8"),
    writeText: (path, text) => {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text);
    },
    log: (line) => console.log(line),
    error: (line) => console.error(line),
    today: () => new Date().toISOString().slice(0, 10),
  };
}

const self = fileURLToPath(import.meta.url);
/** @param {string} p */
const samePath = (p) => (process.platform === "win32" ? resolve(p).toLowerCase() === self.toLowerCase() : resolve(p) === self);
if (process.argv[1] && samePath(process.argv[1])) {
  process.exitCode = main(process.argv.slice(2), nodeIo(fileURLToPath(new URL("../../", import.meta.url))));
}
