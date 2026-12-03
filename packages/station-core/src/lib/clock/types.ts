/** Milliseconds since the Unix epoch (UTC). */
export type EpochMs = number;

/** One server time sample with its measured round trip. */
export interface TimeSample {
  /** Server-reported UTC at response. */
  serverUtcMs: EpochMs;
  /** Measured round-trip time on the device clock. */
  rttMs: number;
  /** serverUtcMs + rttMs / 2 - deviceAtReceipt. */
  offsetMs: number;
}

/** Side effects the clock needs, injected so tests can fake them (Req 10.3). */
export interface StationClockDeps {
  /** Device_Clock reader, e.g. `() => Date.now()`. */
  now: () => EpochMs;
  /** Time_Source fetch, resolves to the server's UTC milliseconds. */
  fetchServerTime: () => Promise<EpochMs>;
  /** Delay used for retry pauses and the per-attempt timeout. Defaults to setTimeout. */
  sleep?: (ms: number) => Promise<void>;
}

export interface StationClock {
  /** Take one server sample (with timeout and retries) and update the offset. */
  sync(): Promise<void>;
  /** Station_Time = device now + offset. */
  now(): EpochMs;
  readonly offsetMs: number;
  /** True when no time source sample has ever succeeded in this session. */
  readonly degraded: boolean;
  readonly bestRttMs: number | null;
}
