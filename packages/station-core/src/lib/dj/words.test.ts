import { describe, expect, it } from "vitest";
import * as scheduler from "../scheduler/constants";
import {
  DEAD_AIR_BOUND_MS,
  DJ_SEGMENT_MAX_MS,
  DJ_SEGMENT_MIN_MS,
  LENGTH_RETRY_LIMIT,
  LENGTH_RETRY_WORD_FACTOR,
  LLM_MIN_INTERVAL_MS,
  LLM_TIMEOUT_MS,
  MAX_WORDS_FOR_SEGMENT,
  MIN_WORDS_FOR_SEGMENT,
  SPEECH_WORDS_PER_MINUTE,
  TTS_TIMEOUT_MS,
} from "./constants";
import { STATION_NAME } from "../../test/legacy-station";
import { countWords, estimateDurationForWords, estimateDurationMs } from "./words";

describe("DJ constants", () => {
  it("have the documented values", () => {
    expect(SPEECH_WORDS_PER_MINUTE).toBe(150);
    expect(LLM_TIMEOUT_MS).toBe(20_000);
    expect(LLM_MIN_INTERVAL_MS).toBe(1_000);
    expect(TTS_TIMEOUT_MS).toBe(60_000);
    expect(LENGTH_RETRY_LIMIT).toBe(2);
    expect(LENGTH_RETRY_WORD_FACTOR).toBe(0.75);
    expect(STATION_NAME).toBe("Godwoken Air");
  });

  it("derives the word bounds from the segment bounds", () => {
    expect(MIN_WORDS_FOR_SEGMENT).toBe(20);
    expect(MAX_WORDS_FOR_SEGMENT).toBe(112);
    expect(estimateDurationForWords(MIN_WORDS_FOR_SEGMENT)).toBeGreaterThanOrEqual(DJ_SEGMENT_MIN_MS);
    expect(estimateDurationForWords(MIN_WORDS_FOR_SEGMENT - 1)).toBeLessThan(DJ_SEGMENT_MIN_MS);
    expect(estimateDurationForWords(MAX_WORDS_FOR_SEGMENT)).toBeLessThanOrEqual(DJ_SEGMENT_MAX_MS);
    expect(estimateDurationForWords(MAX_WORDS_FOR_SEGMENT + 1)).toBeGreaterThan(DJ_SEGMENT_MAX_MS);
  });

  it("re-exports the scheduler bounds instead of copying them", () => {
    expect(DJ_SEGMENT_MIN_MS).toBe(scheduler.DJ_SEGMENT_MIN_MS);
    expect(DJ_SEGMENT_MAX_MS).toBe(scheduler.DJ_SEGMENT_MAX_MS);
    expect(DEAD_AIR_BOUND_MS).toBe(scheduler.DEAD_AIR_BOUND_MS);
  });
});

describe("words", () => {
  it("counts only tokens with a letter or digit", () => {
    expect(countWords("")).toBe(0);
    expect(countWords("  ... -- !! ")).toBe(0);
    expect(countWords("Hello, night -- owls 2 ")).toBe(4);
    expect(countWords("it's\tlate\nnow")).toBe(3);
  });

  it("estimates 400 ms per word at 150 wpm", () => {
    expect(estimateDurationMs("")).toBe(0);
    expect(estimateDurationMs("one")).toBe(400);
    expect(estimateDurationMs("one two three")).toBe(1200);
    expect(estimateDurationForWords(0)).toBe(0);
    expect(estimateDurationForWords(112)).toBe(44_800);
  });
});
