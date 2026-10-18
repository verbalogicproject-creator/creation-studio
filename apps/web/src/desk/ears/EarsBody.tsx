// SPDX-License-Identifier: Apache-2.0
import { useEffect } from "react";
import type { WindowBodyProps } from "../bodies.ts";
import { useAudio } from "../../pages/Synth/audio.ts";
import { useSynth } from "../../pages/Synth/store.ts";
import { chooseEarsSource, earsGeneration, identifyEars, MICROPHONE_EXPLANATION, resetEarsLoudness, startEars, stopEars } from "./controller.ts";
import { useEars, type EarsSource } from "./state.ts";
import { ThisTrack } from "../ThisTrack.tsx";
import { useSelectedChannel } from "../followSelection.ts";
import "./ears.css";

const number = (value: number | null | undefined, digits = 1) => value == null ? "Waiting" : value.toFixed(digits);
export const TRACK_SELECTION_DEBOUNCE_MS = 150;
export const loudnessPosition = (lu: number | null) => lu === null ? 0 : Math.max(0, Math.min(100, (lu + 60) / 60 * 100));
function LoudnessRow({ title, value }: { title: string; value: number | null }) {
  return <div className="ears-loudness-row"><span>{title}</span><div className="ears-strip" aria-hidden="true"><div className="ears-level" style={{ width: `${loudnessPosition(value)}%` }} />{[-14, -9].map((lu) => <i key={lu} style={{ left: `${loudnessPosition(lu)}%` }} />)}</div><output>{number(value)} LUFS</output></div>;
}
export function EarsBody({ window: win }: WindowBodyProps) {
  const source = useEars((s) => s.source), status = useEars((s) => s.status), readings = useEars((s) => s.readings);
  const message = useEars((s) => s.message), identifying = useEars((s) => s.identifying), match = useEars((s) => s.match);
  const ready = useAudio((s) => s.status === "ready");
  const selectedChannel = useSelectedChannel();
  const songTempo = useSynth((s) => s.song.tempo[0]?.bpm ?? 120);
  useEffect(() => {
    if (win.minimised || source !== "track" || !ready) return;
    // A Stop pressed during the debounce bumps the generation, so this start is dropped (Grok, Wave 3 review).
    const scheduled = earsGeneration();
    const timer = window.setTimeout(() => { if (earsGeneration() === scheduled) void startEars("track", false, selectedChannel); }, TRACK_SELECTION_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [win.minimised, source, ready, selectedChannel]);
  useEffect(() => {
    if (source !== "track") return;
    return () => { if (useEars.getState().source === "track") stopEars(); };
  }, [source]);
  useEffect(() => {
    if (!win.minimised && source === "master" && ready && status !== "starting" && status !== "running") void startEars("master");
    return source === "master" ? () => { if (useEars.getState().source === "master") stopEars(); } : undefined;
  }, [win.minimised, source, ready]);
  useEffect(() => { if (win.minimised) stopEars(); }, [win.minimised]);
  useEffect(() => () => stopEars(), []);
  const choose = (next: EarsSource) => {
    if (next === source) {
      if (next === "track" && ready && status !== "running" && !busy) void startEars("track", false, selectedChannel);
      if (next === "master" && ready && status !== "running" && !busy) void startEars("master");
      return;
    }
    chooseEarsSource(next);
  };
  const pitch = readings?.pitch, loudness = readings?.loudness, tempo = readings?.tempo;
  const busy = status === "permission" || status === "starting";
  return <div className="ears">
    <ThisTrack note="Ears follows this track after its fader. Choose Master to hear the mix." />
    <div className="ears-toolbar" role="group" aria-label="Listening source">
      <button data-sag-id="c:ears.track" aria-pressed={source === "track"} onClick={() => choose("track")}>Track</button>
      <button data-sag-id="c:ears.master" aria-pressed={source === "master"} onClick={() => choose("master")}>Master</button>
      <button data-sag-id="c:ears.microphone" aria-pressed={source === "microphone"} onClick={() => choose("microphone")}>Microphone</button>
      {source === "microphone" && <button data-sag-id="c:ears.open-microphone" disabled={busy || status === "running"} onClick={(e) => { if (e.nativeEvent.isTrusted) void startEars("microphone", true); }}>Open microphone</button>}
      {(busy || status === "running") && <button data-sag-id="c:ears.stop" onClick={() => { stopEars(); useEars.setState({ message: "Listening stopped" }); }}>Stop listening</button>}
    </div>
    {source === "microphone" && <p className="ears-explanation">{MICROPHONE_EXPLANATION}</p>}
    <p role="status">{message}</p>
    <section aria-label="Tuner" className="ears-tuner">
      <output data-sag-id="c:ears.pitch" className="ears-note">{pitch?.note ?? "No note"}</output>
      <span>{pitch ? `${pitch.hz.toFixed(1)} Hz` : "Sing or play one note"}</span>
      <div className="ears-needle" role="meter" aria-label="Pitch cents" aria-valuemin={-50} aria-valuemax={50} aria-valuenow={pitch?.cents ?? 0} aria-valuetext={pitch ? `${pitch.cents.toFixed(1)} cents` : "No note"}>
        <i className="ears-centre" /><i className="ears-pointer" hidden={!pitch} style={{ left: `${50 + Math.max(-50, Math.min(50, pitch?.cents ?? 0))}%` }} />
        <span>-50</span><span>0 cents</span><span>+50</span>
      </div>
      <span>{pitch ? `${pitch.cents >= 0 ? "+" : ""}${pitch.cents.toFixed(1)} cents, confidence ${(pitch.confidence * 100).toFixed(0)}%` : "Waiting for a steady note"}</span>
    </section>
    <section data-sag-id="c:ears.loudness" aria-label="Live loudness" className="ears-loudness">
      <div className="ears-marks"><span>-14 LUFS</span><span>-9 LUFS</span></div>
      <LoudnessRow title="Momentary" value={loudness?.momentaryLufs ?? null} />
      <LoudnessRow title="Short-term" value={loudness?.shortTermLufs ?? null} />
      <LoudnessRow title="Integrated since reset" value={loudness?.integratedLufs ?? null} />
      <button data-sag-id="c:ears.reset" disabled={status !== "running"} onClick={resetEarsLoudness}>Reset loudness</button>
    </section>
    <section className="ears-tempo" aria-label="Tempo follow">
      <output data-sag-id="c:ears.tempo">{number(tempo?.bpm)} BPM</output>
      <span className={`ears-lock${tempo?.locked ? " is-locked" : ""}`} role="status">{tempo?.locked ? "Locked" : "Following"}</span>
      <span>{tempo?.bpm ? `Confidence ${(tempo.confidence * 100).toFixed(0)}%` : "Waiting for a steady beat"}</span><span>Song {songTempo.toFixed(1)} BPM</span>
    </section>
    <div className="ears-toolbar"><button data-sag-id="c:ears.identify" disabled={status !== "running" || identifying} onClick={() => void identifyEars()}>Identify</button><output aria-live="polite">{match}</output></div>
    <p className="ears-explanation">Loudness needs 0.4 seconds for momentary and 3 seconds for short-term. Tempo follows an 8 second window and does not change the song. Audio is kept in page memory for at most 8 seconds and discarded when listening stops.</p>
  </div>;
}
