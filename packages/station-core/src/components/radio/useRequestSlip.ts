"use client";
// Wires the browser fetch and storage to the request-slip controller. No logic beyond wiring.
import { useEffect, useMemo, useRef, useState } from "react";
import { browserFetchJson, createListenerToken, createStorage } from "./browser-ports";
import { createRequestSlipController, type RequestSlipController, type SlipForm, type SlipView } from "./request-slip-controller";

export function useRequestSlip(stationNow: () => number) {
  const [view, setView] = useState<SlipView | undefined>(undefined);
  const ref = useRef<RequestSlipController | null>(null);
  const nowRef = useRef(stationNow);

  useEffect(() => {
    nowRef.current = stationNow;
  }, [stationNow]);

  useEffect(() => {
    const storage = createStorage();
    const controller = createRequestSlipController({
      fetchJson: browserFetchJson,
      storage,
      getListenerToken: createListenerToken(storage),
      setTimer: (ms, fn) => {
        const id = setTimeout(fn, ms);
        return () => clearTimeout(id);
      },
      stationNow: () => nowRef.current(),
    });
    ref.current = controller;
    const unsubscribe = controller.subscribe(setView);
    controller.start();
    return () => {
      unsubscribe();
      controller.dispose();
      ref.current = null;
    };
  }, []);

  const actions = useMemo(
    () => ({
      submit: (form: SlipForm) => ref.current?.submit(form) ?? Promise.resolve(false),
      reloadCatalog: () => ref.current?.reloadCatalog(),
    }),
    [],
  );
  return { view, actions };
}
