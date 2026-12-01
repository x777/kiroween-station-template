// Feature: local-ollama, Property 5: only hosts on this machine are accepted
import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "../../scheduler/testing/helpers";
import { parseOllamaHost } from "./ollama-select";

const octet = fc.integer({ min: 0, max: 255 });
const arbLoopback = fc.oneof(
  fc.constant("localhost"),
  fc.constant("[::1]"),
  fc.constant("0.0.0.0"),
  fc.tuple(octet, octet, octet).map(([a, b, c]) => `127.${a}.${b}.${c}`),
);
const arbRemote = fc.oneof(
  fc.tuple(fc.integer({ min: 1, max: 223 }).filter((a) => a !== 127), octet, octet, octet).map((p) => p.join(".")),
  fc.constantFrom("example.com", "ollama.internal", "localhost.example.com", "host.docker.internal", "[2001:db8::1]", "evil-localhost"),
);
const arbPort = fc.option(fc.integer({ min: 1, max: 65535 }), { nil: undefined });
const arbScheme = fc.constantFrom("", "http://", "https://");
const arbPath = fc.constantFrom("", "/", "/api", "/x/y?z=1");

const build = (scheme: string, host: string, port: number | undefined, path: string) => `${scheme}${host}${port === undefined ? "" : `:${port}`}${path}`;

describe("parseOllamaHost", () => {
  it("Property 5: accepted iff the host is loopback; accepted URLs have a port and no path", () => {
    fc.assert(
      fc.property(fc.boolean(), arbLoopback, arbRemote, arbScheme, arbPort, arbPath, (local, lh, rh, scheme, port, path) => {
        const raw = build(scheme, local ? lh : rh, port, path);
        const r = parseOllamaHost(raw);
        ok(r.ok === local, () => `${raw}: expected ok=${local}`);
        if (r.ok) {
          ok(/^https?:\/\/[^/?#]+:\d+$/.test(r.url), () => `${r.url} needs an explicit port and no path`);
          ok(port === undefined || r.url.endsWith(`:${port}`), () => `${r.url} lost port ${port}`);
          const u = new URL(r.url);
          ok(["localhost", "[::1]"].includes(u.hostname) || u.hostname.startsWith("127."), () => `${r.url} is not loopback`);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
