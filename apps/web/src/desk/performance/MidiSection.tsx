import { REPEAT_TICKS, type RepeatRate } from "@creation-studio/synth";
import { useMidiLearn } from "../../pages/Synth/midilearn.ts";
import { useSynth } from "../../pages/Synth/store.ts";
import { useLive } from "../../pages/Synth/audio.ts";
import { Choice } from "../editors/Choice.tsx";
import { armTrack, configure, connectMidi, tap, usePerformance } from "./controller.ts";

/** Browser settings and hardware belong to the viewer, alongside Project settings. */
export function MidiSection() {
  const keys = usePerformance((s) => s.keys), octave = usePerformance((s) => s.octave), velocity = usePerformance((s) => s.velocity);
  const inputs = usePerformance((s) => s.inputs), input = usePerformance((s) => s.input), channel = usePerformance((s) => s.channel);
  const last = usePerformance((s) => s.last), midi = usePerformance((s) => s.midi), problem = usePerformance((s) => s.problem), recording = usePerformance((s) => s.recording), countdown = usePerformance((s) => s.countdown);
  const countIn = usePerformance((s) => s.countIn), metro = usePerformance((s) => s.metro), level = usePerformance((s) => s.level);
  const grid = usePerformance((s) => s.grid), strength = usePerformance((s) => s.strength), repeat = usePerformance((s) => s.repeat);
  const source = usePerformance((s) => s.source);
  const learning = useMidiLearn((s) => s.learning?.name);
  const armed = useLive((s) => s.armed), wanted = useLive((s) => s.wanted);
  const channels = useSynth((s) => s.song.channels);
  return <section className="desk-midi" aria-label="MIDI and playing">
    <h3>MIDI</h3>
    <button type="button" onClick={() => void connectMidi()}>Connect MIDI</button>
    <p role="status">{midi}</p>
    <p aria-live="polite">{last || "Play a key: the last note and the track it plays show here."}</p>
    <label>Armed track <Choice aria-label="Armed track" value={armed ?? wanted ?? ""} onChange={(e) => void armTrack(e.target.value)}><option value="">None</option>{channels.filter((c) => c.kind === "instrument").map((c) => <option key={c.id} value={c.id}>{c.name || c.id}</option>)}</Choice></label>
    {!armed && <p>Choose an instrument track here, or focus its piano roll, to play and record.</p>}
    <label>Note input <Choice aria-label="MIDI input" value={input} onChange={(e) => configure({ input: e.target.value })}><option value="all">All inputs</option>{inputs.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</Choice></label>
    <label>Note channel <Choice aria-label="MIDI channel" value={channel} onChange={(e) => configure({ channel: e.target.value })}><option value="all">All channels</option>{Array.from({ length: 16 }, (_, i) => <option key={i} value={i}>{i + 1}</option>)}</Choice></label>
    {learning && <p role="status">Move a MIDI CC to learn {learning}. <button type="button" onClick={() => useMidiLearn.setState({ learning: undefined })}>Cancel learn</button></p>}
    <h3>Computer keys</h3>
    <button type="button" aria-pressed={keys} onClick={() => configure({ keys: !keys })}>Keys {keys ? "on" : "off"} (K)</button>
    <p>Like a piano: A S D F G H J K L are the white keys from C, and W E T Y U O P the black keys above them. Z and X change the octave. R records, Space plays, Escape turns Keys off.</p>
    <p>Lower octave {octave - 1}</p>
    <label>Velocity <input aria-label="Key velocity" type="range" min={1} max={127} value={velocity} onChange={(e) => configure({ velocity: Number(e.target.value) })} /> {velocity}</label>
    <h3>Recording</h3>
    <p role="status">{recording === "count-in" ? `Count-in: ${countdown} beats` : recording === "recording" ? source === "voice" ? "Hum your melody. The click is muted. Stop or press Record to finish." : "Recording notes and controller moves. Stop or press Record to finish the take." : recording === "finishing" ? "Turning your hum into notes…" : recording === "starting" ? "Starting audio for recording" : "Choose Keys or Voice beside Record (R)."}</p>
    {source === "voice" && <p>Headphones are advised: the click and the song can bleed into the mic. Voice counts in one bar, then mutes the click, and snaps notes to the key and 1/16 grid.</p>}
    <label>Count-in <Choice aria-label="Count-in" disabled={source === "voice"} value={source === "voice" ? 1 : countIn} onChange={(e) => configure({ countIn: Number(e.target.value) })}>{[0, 1, 2].map((n) => <option key={n} value={n}>{n === 0 ? "Off" : `${n} ${n === 1 ? "bar" : "bars"}`}</option>)}</Choice></label>
    <button type="button" aria-pressed={metro} onClick={() => configure({ metro: !metro })}>Metronome {metro ? "on" : "off"}</button>
    <label>Click level <input aria-label="Metronome level" type="range" min={0} max={1} step={0.01} value={level} onChange={(e) => configure({ level: Number(e.target.value) })} /></label>
    <label>Quantise <Choice aria-label="Record quantise" disabled={source === "voice"} value={source === "voice" ? 0.25 : grid} onChange={(e) => configure({ grid: Number(e.target.value) })}><option value={0}>Off</option><option value={0.25}>1/16</option><option value={0.5}>1/8</option></Choice></label>
    <label>Strength <input aria-label="Record quantise strength" disabled={source === "voice"} type="range" min={0} max={1} step={0.05} value={source === "voice" ? 1 : strength} onChange={(e) => configure({ strength: Number(e.target.value) })} /> {Math.round((source === "voice" ? 1 : strength) * 100)}%</label>
    <h3>Repeat and tempo</h3>
    <button type="button" aria-pressed={repeat !== "off"} onClick={() => configure({ repeat: repeat === "off" ? "1/16" : "off" })}>Repeat {repeat === "off" ? "off" : "on"}</button>
    <label>Repeat <Choice aria-label="Note repeat" value={repeat} onChange={(e) => configure({ repeat: e.target.value as RepeatRate | "off" })}><option value="off">Off</option>{Object.keys(REPEAT_TICKS).map((r) => <option key={r} value={r}>{r}</option>)}</Choice></label>
    <button type="button" onClick={() => tap()}>Tap tempo (T)</button>
    {problem && <p role="alert">{problem}</p>}
  </section>;
}
