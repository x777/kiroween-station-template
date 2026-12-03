"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RadioContent } from "../../lib/radio/content";
import { frequencyValue, type Tenths } from "../../lib/radio/dial";
import { INITIAL_GUIDE, guideReducer, type GuideEvent, type GuideState } from "../../lib/radio/guide";
import { nowPlayingText } from "../../lib/radio/now-playing-text";
import { lampAttr, lampOf } from "../../lib/radio/radio-state";
import { lateNightLabel, themeName } from "../../lib/radio/theme";
import { generatedMusicCredit } from "../../lib/music/credits";
import { createStorage } from "./browser-ports";
import { GhostGuide } from "./GhostGuide";
import { HauntedNotice } from "./HauntedNotice";
import { NowPlayingPanel } from "./NowPlayingPanel";
import { OnAirLamp } from "./OnAirLamp";
import { PowerSwitch } from "./PowerSwitch";
import { DEBUG_CLOCK, PreviewClock } from "./PreviewClock";
import { RadioCabinet } from "./RadioCabinet";
import { RadioErrorBoundary } from "./RadioErrorBoundary";
import { RequestSlip } from "./RequestSlip";
import { STORAGE_KEYS, type SlipForm } from "./request-slip-controller";
import { TuneInButton } from "./TuneInButton";
import { TuningDial } from "./TuningDial";
import { useRequestSlip } from "./useRequestSlip";
import { useStationSession } from "./useStationSession";

export interface RadioInitial {
  /** Server-rendered "what is on air" line for the off state (Req 1.8). */
  offAirLine: string;
  /** Theme from the server's own clock, the Time_Source (design decision 5). */
  themeFlag: boolean;
}

/** What the radio derives once from the station's content. */
function contentView({ personaNames, program }: RadioContent) {
  return {
    textCtx: { personaNames },
    lateLabel: lateNightLabel(personaNames["late-night-host"]),
    /** Visible disclosure while generated music is in the catalog (generated-music Req 7.1). */
    musicCredit: generatedMusicCredit(program.base.manifest),
  };
}

function Radio({ content, initial, onRemount }: { content: RadioContent; initial: RadioInitial; onRemount: () => void }) {
  const { textCtx, lateLabel, musicCredit } = useMemo(() => contentView(content), [content]);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const { view, actions } = useStationSession(audioRef, DEBUG_CLOCK, content.program, content.dial);
  const slip = useRequestSlip(actions.stationNow);
  const storage = useMemo(() => createStorage(), []);
  const [guide, setGuide] = useState<GuideState>(INITIAL_GUIDE);

  const dispatchGuide = useCallback(
    (e: GuideEvent) => {
      setGuide((prev) => {
        const r = guideReducer(prev, e);
        if (r.persistSeen) storage.set(STORAGE_KEYS.guideSeen, "1"); // idempotent; ignored when storage fails (Req 9.9)
        return r.state;
      });
    },
    [storage],
  );

  useEffect(() => {
    // Storage is read after hydration, so server and client render the same first frame.
    const seen = storage.get(STORAGE_KEYS.guideSeen) === "1";
    const t = setTimeout(() => dispatchGuide({ type: "load", seen }), 0);
    return () => clearTimeout(t);
  }, [storage, dispatchGuide]);

  const radioState = view?.radioState ?? "off";
  const lamp = view?.lamp ?? lampOf("off");
  const dial = view?.dial ?? content.dial.station;
  const synced = view?.firstSyncDone ?? false;
  const theme = themeName(synced ? view!.themeFlag : initial.themeFlag);
  const text =
    radioState === "off" && !synced ? { primary: initial.offAirLine } : nowPlayingText(radioState, view?.nowPlaying, view?.previous, textCtx);
  const itemType = radioState === "on-air" || radioState === "dead-air" ? (view?.nowPlaying?.item.type ?? "none") : radioState;
  const condition = view?.condition;
  const sessionOn = radioState !== "off";

  const tuneIn = () => {
    actions.tuneIn();
    dispatchGuide({ type: "tuned-in" });
  };
  const togglePower = () => {
    if (sessionOn) actions.powerOff();
    else {
      actions.tuneIn({ keepDial: true });
      dispatchGuide({ type: "tuned-in" });
    }
  };
  const setDial = (t: Tenths) => {
    actions.setDial(t);
    dispatchGuide({ type: "dial-moved" });
  };
  const submit = async (form: SlipForm) => {
    const accepted = await slip.actions.submit(form);
    dispatchGuide({ type: "request-submitted" });
    return accepted;
  };
  const onEscape = useCallback(() => dispatchGuide({ type: "escape" }), [dispatchGuide]);

  return (
    <div className="radio" data-radio-state={radioState} data-theme={theme} data-lamp={lampAttr(radioState)}>
      <audio ref={audioRef} preload="none" />
      <div className="radio__fog" aria-hidden="true" />
      <RadioCabinet theme={theme} lamp={<OnAirLamp lamp={lamp} attr={lampAttr(radioState)} />} {...(theme === "late-night" ? { showLabel: lateLabel } : {})}>
        <div className="controls">
          <PowerSwitch on={sessionOn} onToggle={togglePower} />
          <TuneInButton onTuneIn={tuneIn} active={sessionOn} stationFrequency={frequencyValue(content.dial.station, content.dial)} />
        </div>
        <TuningDial value={dial} onChange={setDial} spec={content.dial} unit={content.dialUnit} stationName={content.stationName} />
        <NowPlayingPanel text={text} itemType={itemType} previewClock={(view?.debugOffsetMs ?? 0) !== 0} />
        {condition && condition !== "empty-frequency" ? <HauntedNotice code={condition} onRetune={condition === "unknown" ? onRemount : undefined} /> : null}
        {view?.clockDegraded && condition !== "clock-degraded" ? <HauntedNotice code="clock-degraded" subtle /> : null}
      </RadioCabinet>
      <div className="radio__side">
        <RequestSlip view={slip.view} onSubmit={submit} onRetryCatalog={slip.actions.reloadCatalog} />
        <GhostGuide
          guide={guide}
          {...(condition ? { condition } : {})}
          onDismiss={() => dispatchGuide({ type: "dismiss" })}
          onEscape={onEscape}
          onAskWisp={() => dispatchGuide({ type: "ask-wisp" })}
        />
        <PreviewClock offsetMs={view?.debugOffsetMs ?? 0} onJump={actions.jumpToLateNight} onReset={actions.resetDebugClock} />
      </div>
      {musicCredit ? (
        <p className="radio__credit" data-music-credit="generated">
          {musicCredit}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Client root. The station app hands in its own content (station-template task 6.2), from a client entry, because the
 * content holds functions (the licence index) that a server page cannot pass. The error boundary's Retune remounts
 * the radio with a new session (Req 7.9).
 */
export function RadioApp({ content, initial }: { content: RadioContent; initial: RadioInitial }) {
  const [generation, setGeneration] = useState(0);
  const remount = useCallback(() => setGeneration((g) => g + 1), []);
  return (
    <RadioErrorBoundary onRetune={remount}>
      <Radio key={generation} content={content} initial={initial} onRemount={remount} />
    </RadioErrorBoundary>
  );
}
