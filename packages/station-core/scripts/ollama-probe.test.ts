import { describe, expect, it } from "vitest";
import { parseNvidiaSmi, parseTags } from "./ollama-probe";

describe("parseNvidiaSmi", () => {
  it("reads name and MiB per line and skips junk", () => {
    expect(parseNvidiaSmi("NVIDIA GeForce RTX 4060, 8188\r\nNVIDIA A100-SXM4-80GB, 81920\n\nerror line\nX, n/a\n")).toEqual([
      { name: "NVIDIA GeForce RTX 4060", vramBytes: 8188 * 2 ** 20 },
      { name: "NVIDIA A100-SXM4-80GB", vramBytes: 81920 * 2 ** 20 },
    ]);
  });
});

describe("parseTags", () => {
  it("keeps name, size, capabilities and the remote marker", () => {
    expect(
      parseTags({
        models: [
          { name: "qwen3:8b", size: 5_200_000_000, capabilities: ["completion", "thinking"] },
          { model: "mistral:7b-instruct", size: 4_400_000_000 },
          { name: "gpt-oss:120b-cloud", size: 384, remote_host: "https://ollama.com:443" },
          { name: "broken" },
          "junk",
        ],
      }),
    ).toEqual([
      { name: "qwen3:8b", sizeBytes: 5_200_000_000, capabilities: ["completion", "thinking"] },
      { name: "mistral:7b-instruct", sizeBytes: 4_400_000_000 },
      { name: "gpt-oss:120b-cloud", sizeBytes: 384, remote: true },
    ]);
  });
  it("returns an empty list for an unexpected body", () => {
    expect(parseTags(null)).toEqual([]);
    expect(parseTags({ models: "x" })).toEqual([]);
  });
});
