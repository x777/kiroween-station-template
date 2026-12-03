// Request_Slip controller (Req 11.1, 11.3 to 11.5, 11.7, 11.8, 11.11 to 11.15). Plain TypeScript with
// injected fetch, storage, timer and Station_Time so it is tested in Node. Only same-origin routes.
import { REQUEST_STATUS_POLL_MS } from "../../lib/radio/constants";
import {
  parseStatusResponse,
  parseSubmitResponse,
  parseTrackedRequest,
  serializeTrackedRequest,
  slipDisplay,
  type SlipDisplay,
  type SlipResponse,
  type TrackedRequest,
} from "../../lib/radio/request-slip";

export interface JsonResponse {
  status: number;
  /** Parsed JSON body, or undefined when the body was not JSON. */
  body: unknown;
}
export type FetchJson = (url: string, init?: { method?: "GET" | "POST"; headers?: Record<string, string>; body?: string }) => Promise<JsonResponse>;

export interface StoragePort {
  get(key: string): string | undefined;
  set(key: string, value: string): void;
  remove(key: string): void;
}

export const STORAGE_KEYS = Object.freeze({
  listenerToken: "godwoken-air:listener-token",
  trackedRequest: "godwoken-air:tracked-request",
  guideSeen: "godwoken-air:guide-seen",
});

export interface CatalogTrack {
  file: string;
  title: string;
  artist: string;
}

export interface SlipForm {
  trackFile: string;
  displayName: string;
  dedication: string;
}

export interface SlipView {
  catalog: CatalogTrack[];
  catalogState: "loading" | "ready" | "error";
  submitting: boolean;
  display?: SlipDisplay;
  tracked?: TrackedRequest;
  /** Increments when a submission was accepted, so the form can clear itself. */
  acceptedCount: number;
}

export interface SlipControllerDeps {
  fetchJson: FetchJson;
  storage: StoragePort;
  getListenerToken: () => string;
  setTimer: (ms: number, fn: () => void) => () => void;
  stationNow: () => number;
}

export interface RequestSlipController {
  start(): void;
  reloadCatalog(): void;
  /** Resolves true when the request was accepted (queued), so the form can clear. */
  submit(form: SlipForm): Promise<boolean>;
  view(): SlipView;
  subscribe(fn: (v: SlipView) => void): () => void;
  dispose(): void;
}

function parseCatalog(r: JsonResponse): CatalogTrack[] | undefined {
  const tracks = (r.body as { tracks?: unknown } | null)?.tracks;
  if (r.status !== 200 || !Array.isArray(tracks)) return undefined;
  const out: CatalogTrack[] = [];
  for (const t of tracks) {
    if (t && typeof t.file === "string" && typeof t.title === "string" && typeof t.artist === "string") out.push({ file: t.file, title: t.title, artist: t.artist });
  }
  return out;
}

export function createRequestSlipController(deps: SlipControllerDeps): RequestSlipController {
  let state: SlipView = { catalog: [], catalogState: "loading", submitting: false, acceptedCount: 0 };
  const listeners = new Set<(v: SlipView) => void>();
  let cancelPoll: (() => void) | undefined;
  let disposed = false;
  let pollGen = 0;

  const set = (patch: Partial<SlipView>) => {
    state = { ...state, ...patch };
    for (const fn of [...listeners]) fn(state);
  };

  const store = (t: TrackedRequest | undefined) => {
    try {
      if (t) deps.storage.set(STORAGE_KEYS.trackedRequest, serializeTrackedRequest(t));
      else deps.storage.remove(STORAGE_KEYS.trackedRequest);
    } catch {
      // storage unavailable: keep it in memory for this page
    }
  };

  const titleOf = (file: string) => state.catalog.find((t) => t.file === file)?.title;

  async function loadCatalog(): Promise<void> {
    set({ catalogState: "loading" });
    try {
      const tracks = parseCatalog(await deps.fetchJson("/api/requests/catalog"));
      if (disposed) return;
      set(tracks ? { catalog: tracks, catalogState: "ready" } : { catalogState: "error" });
    } catch {
      if (!disposed) set({ catalogState: "error" });
    }
  }

  const schedulePoll = (gen: number) => {
    cancelPoll?.();
    cancelPoll = deps.setTimer(REQUEST_STATUS_POLL_MS, () => void pollStatus(gen));
  };

  async function pollStatus(gen: number): Promise<void> {
    const tracked = state.tracked;
    if (disposed || gen !== pollGen || !tracked) return;
    let r: SlipResponse;
    try {
      const res = await deps.fetchJson(`/api/requests/${encodeURIComponent(tracked.requestId)}`, {
        headers: { "x-listener-token": deps.getListenerToken() },
      });
      r = parseStatusResponse(res.status, res.body);
    } catch {
      r = { kind: "network" };
    }
    if (disposed || gen !== pollGen) return;
    const display = slipDisplay(state.display, r, deps.stationNow());
    if (r.kind === "not-found") {
      store(undefined);
      set({ display, tracked: undefined });
      return;
    }
    if (r.kind === "status") {
      const next: TrackedRequest = {
        requestId: tracked.requestId,
        status: r.status,
        ...(r.reason ? { reason: r.reason } : {}),
        ...(display.trackTitle ? { trackTitle: display.trackTitle } : {}),
        ...(r.airedMs !== undefined ? { airedMs: r.airedMs } : {}),
      };
      store(next);
      set({ display, tracked: next });
    } else {
      set({ display });
    }
    if (display.poll) schedulePoll(gen); // stop at aired or rejected (Req 11.8)
  }

  return {
    start() {
      void loadCatalog();
      let raw: string | undefined;
      try {
        raw = deps.storage.get(STORAGE_KEYS.trackedRequest);
      } catch {
        raw = undefined;
      }
      const tracked = parseTrackedRequest(raw);
      if (raw !== undefined && !tracked) store(undefined);
      if (tracked) {
        const display = slipDisplay(
          undefined,
          { kind: "status", status: tracked.status, ...(tracked.reason ? { reason: tracked.reason } : {}), ...(tracked.airedMs !== undefined ? { airedMs: tracked.airedMs } : {}), trackTitle: tracked.trackTitle ?? "" },
          deps.stationNow(),
        );
        set({ tracked, display });
        void pollStatus(++pollGen); // Req 11.11
      }
    },

    reloadCatalog() {
      void loadCatalog();
    },

    async submit(form) {
      if (state.submitting || disposed) return false; // one press, one submission (Req 11.15)
      set({ submitting: true });
      let r: SlipResponse;
      try {
        const res = await deps.fetchJson("/api/requests", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ trackFile: form.trackFile, displayName: form.displayName, dedication: form.dedication, listenerToken: deps.getListenerToken() }),
        });
        r = parseSubmitResponse(res.status, res.body);
      } catch {
        r = { kind: "network" };
      }
      if (disposed) return false;
      const trackTitle = titleOf(form.trackFile);
      if (r.kind === "submitted") {
        pollGen++;
        cancelPoll?.();
        const display = slipDisplay(trackTitle ? { keepForm: false, clearTracked: false, poll: false, trackTitle } : undefined, r, deps.stationNow());
        if (r.status === "queued") {
          const tracked: TrackedRequest = { requestId: r.requestId, status: "queued", ...(trackTitle ? { trackTitle } : {}) };
          store(tracked);
          set({ submitting: false, display, tracked, acceptedCount: state.acceptedCount + 1 });
          schedulePoll(pollGen);
          return true;
        } else {
          store(undefined);
          set({ submitting: false, display, tracked: undefined });
        }
        return false;
      }
      // network or retry-later: keep the form and any tracked request (Req 11.12, 11.13).
      set({ submitting: false, display: slipDisplay(state.display, r, deps.stationNow()) });
      return false;
    },

    view: () => state,

    subscribe(fn) {
      listeners.add(fn);
      fn(state);
      return () => listeners.delete(fn);
    },

    dispose() {
      disposed = true;
      cancelPoll?.();
      listeners.clear();
    },
  };
}
