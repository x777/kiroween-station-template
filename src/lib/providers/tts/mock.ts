// Mock_TtsProvider (Req 6.7): writes nothing, reports the Estimated_Duration.
import { estimateDurationMs } from "../../dj/words";
import type { TtsProvider, TtsResult } from "./types";

export class MockTtsProvider implements TtsProvider {
  readonly name = "mock" as const;
  async synthesize(text: string): Promise<TtsResult> {
    return { ok: true, kind: "text-only", estimatedMs: estimateDurationMs(text) };
  }
}
