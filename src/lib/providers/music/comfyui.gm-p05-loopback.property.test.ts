// Feature: generated-music, Property 5: The music server is only ever this machine
import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "@station/core/lib/scheduler/testing/helpers";
import { parseLocalUrl } from "./comfyui";

const arbLoopback = fc.oneof(
  fc.constant("localhost"),
  fc.constant("[::1]"),
  fc.tuple(fc.nat(255), fc.nat(255), fc.nat(255)).map(([a, b, c]) => `127.${a}.${b}.${c}`),
);
const arbRemote = fc.oneof(
  fc.constantFrom("example.org", "192.168.1.10", "10.0.0.5", "0.0.0.0", "[2001:db8::1]", "comfy.local", "128.0.0.1", "localhost.evil.com"),
  fc.tuple(fc.integer({ min: 1, max: 126 }), fc.nat(255)).map(([a, b]) => `${a}.${b}.0.1`),
);

describe("parseLocalUrl", () => {
  it("Property 5: accepts exactly localhost, 127.0.0.0/8 and ::1, and never keeps a path or credentials", () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        arbLoopback,
        arbRemote,
        fc.option(fc.integer({ min: 1, max: 65535 }), { nil: undefined }),
        fc.constantFrom("", "http://", "https://"),
        fc.constantFrom("", "/", "/prompt?x=1"),
        (local, lo, remote, port, scheme, path) => {
          const host = local ? lo : remote;
          const raw = `${scheme}${host}${port ? `:${port}` : ""}${path}`;
          const r = parseLocalUrl(raw);
          ok(r.ok === local, () => `${raw}: ok=${r.ok}`);
          if (r.ok) {
            ok(!r.url.includes("@") && !/\/prompt/.test(r.url) && !r.url.endsWith("/"), () => `${raw} -> ${r.url}`);
            ok(r.url.endsWith(`:${port ?? 8188}`), () => `${raw} -> ${r.url}: port`);
          }
          ok(!parseLocalUrl(`http://user:pw@${lo}:8188`).ok, "credentials must be refused");
        },
      ),
      { numRuns: NUM_RUNS },
    );
    ok(parseLocalUrl(undefined).ok && parseLocalUrl("").ok, "empty means the default local URL");
  });
});
