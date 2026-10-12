import { sagIds } from "../../../desk/sag/ids.ts";
// The transport bar, always visible: position (bar:beat), tempo, CPU, the Lost key, Play, Stop,
// Record, Loop and Panic. Phone portrait is two rows (106 px), wider screens one row (56 px);
// the CSS lays it out, this is one component. Position is read on a setInterval, not on
// requestAnimationFrame.
import { toggleRecord, usePerformance } from "../../../desk/performance/controller.ts";
import { useEffect, useState } from "react";
import { ackLost, panic, positionBeat, stop, togglePlay, useAudio } from "../audio.ts";
import { formatBpm, formatPosition } from "../format.ts";
import { IconLoop, IconPanic, IconPause, IconPlay, IconRecord, IconStop, IconWarn } from "../controls/icons.tsx";
import { Key } from "../controls/Key.tsx";
import type { ParamSpec } from "../controls/logic.ts";
import { ExportSheet } from "./ExportSheet.tsx";
import { NumberEntry } from "../controls/NumberEntry.tsx";
import { synthStore, useSynth } from "../store.ts";

const TEMPO: ParamSpec = { min: 20, max: 400, unit: "BPM", default: 145, step: 0.5, fineStep: 0.1, pageStep: 5, decimals: 1 };
const CPU_SEGMENTS = 10;

function PositionLcd() {
  const perBar = useSynth((s) => s.song.meter[0]?.numerator ?? 4);
  const playing = useAudio((s) => s.playing);
  const [text, setText] = useState(() => formatPosition(0));
  useEffect(() => {
    const tick = () => setText(formatPosition(positionBeat(), perBar));
    tick();
    const id = window.setInterval(tick, playing ? 80 : 250);
    return () => window.clearInterval(id);
  }, [playing, perBar]);
  return (
    <div className="cs-lcd cs-tp__pos" data-ctl="transport.position" role="timer" aria-label="Position, bar and beat">
      <span className="cs-lbl">Bar : beat</span>
      <b>{text}</b>
    </div>
  );
}

/** Appears only after a dropout; tapping it acknowledges, and it goes away until the count rises again. */
export function LostKey({ lost, onAck }: { lost: number; onAck: () => void }) {
  if (lost <= 0) return null;
  return (
    <Key ctl="transport.lost" variant="amber" icon={<IconWarn />} label={`Lost ×${lost}`} ariaLabel={`Audio dropped out ${lost} ${lost === 1 ? "time" : "times"}. Tap to acknowledge.`} className="cs-tp__lost" onClick={onAck} />
  );
}

export function TransportBar({ enableRecording = false }: { enableRecording?: boolean } = {}) {
  const recording = usePerformance((s) => s.recording);
  const bpm = useSynth((s) => s.song.tempo[0]?.bpm ?? 120);
  const loop = useSynth((s) => s.song.loop.enabled);
  const playing = useAudio((s) => s.playing);
  const lost = useAudio((s) => s.underruns - s.acked);
  const engineErrors = useAudio((s) => s.engineErrors);
  const [tempoOpen, setTempoOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  return (
    <div className="cs-tp" role="group" aria-label="Transport">
      <PositionLcd />
      <button type="button" className="cs-lcd cs-lcd--button cs-tp__bpm" data-ctl="transport.tempo" disabled={playing} title={playing ? "Stop to change the tempo" : undefined} aria-label={`Tempo ${formatBpm(bpm)} BPM. ${playing ? "Stop to change it." : "Tap to type a value."}`} onClick={() => setTempoOpen(true)}>
        <span className="cs-lbl">BPM</span>
        <b>{formatBpm(bpm)}</b>
      </button>
      <div className="cs-tp__cpu">
        <div className="cs-tp__cpu-text">
          <span className="cs-lbl">CPU</span>
          <span className="cs-tp__cpu-num" data-ctl="transport.cpu">
            {"—"}
          </span>
        </div>
        <div className="cs-cpu" role="img" aria-label="CPU load not measured yet">
          {Array.from({ length: CPU_SEGMENTS }, (_, i) => (
            <i key={i} />
          ))}
        </div>
        <LostKey lost={lost} onAck={ackLost} />
      </div>
      <div className="cs-tp__btns">
        <Key ctl="transport.play" toggle on={playing} square icon={playing ? <IconPause /> : <IconPlay />} ariaLabel="Play" title={playing ? "Pause" : "Play"} onClick={() => void togglePlay()} />
        <Key ctl="transport.stop" square icon={<IconStop />} ariaLabel="Stop" title="Stop and return to the start" onClick={stop} />
        <Key ctl="transport.record" toggle lamp="tally" on={enableRecording && recording !== "off"} square disabled={!enableRecording} icon={<IconRecord />} ariaLabel="Record" title={enableRecording ? "Record notes (R)" : "Note recording is available on the desk"} onClick={() => void toggleRecord()} />
        <Key ctl="transport.loop" toggle on={loop} square icon={<IconLoop />} ariaLabel="Loop" title={loop ? "Loop on" : "Loop off"} onClick={() => synthStore.getState().setLoopEnabled(!loop)} />
        <Key sagId={sagIds.command("file.export")} ctl="transport.export" label="Export" ariaLabel="Export the song as audio or MIDI" title="Export WAV, MP3, stems or MIDI" onClick={() => setExportOpen(true)} />
      </div>
      <Key ctl="transport.panic" variant="danger" icon={<IconPanic />} label="Panic" ariaLabel="Panic: stop all sound" className="cs-tp__panic" onClick={panic} />
      <span className="cs-sr" role="status">
        {lost > 0 ? `Audio dropped out ${lost} ${lost === 1 ? "time" : "times"}` : ""}
      </span>
      {engineErrors.length > 0 && (
        <div className="cs-banner cs-tp__error" role="alert">
          The sound engine reported an error: {engineErrors[0]} Press Panic, then reload the page.
        </div>
      )}
      {exportOpen && <ExportSheet open onClose={() => setExportOpen(false)} />}
      <NumberEntry
        open={tempoOpen}
        ctl="transport.tempo"
        title="Tempo"
        subtitle="BPM"
        value={bpm}
        spec={TEMPO}
        presets={[{ label: "120", value: 120 }, { label: "140", value: 140 }, { label: "145", value: 145 }, { label: "150", value: 150 }]}
        onSet={(v) => {
          setTempoOpen(false);
          synthStore.getState().setTempo(v);
        }}
        onClose={() => setTempoOpen(false)}
      />
    </div>
  );
}
