// The Forge: prompt -> a few seconds of chaos -> bend the whole take -> GRAB one 1/16 chunk -> a Sample Synth note you play. This view is the middle:
// the source take (name, length, measured tempo and key, a player), the recipe over the whole take (the magic steps, inline), the processed take's
// waveform with the GRAB WINDOW over it (exactly 15000 / BPM ms: a 1/16 at the song's tempo; 1/8 and 1/32 too), heard while the finger holds and
// dragged by finger, by the Start field, or by nudge keys; Random (with Back) and Snap to onset; Grab; and the Chunks strip with what each chunk can
// become (a new Sample Synth track, a track's new sample, a Sound, a Drum Kit pad). Nothing here spends: the recipe and the grab are free. Logic is in
// forge.ts and forgeStore.ts (tested without a DOM).
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { useStore } from "zustand";
import { api as serverApi, type Asset } from "../../../api.ts";
import { Key } from "../controls/Key.tsx";
import { Sheet } from "../controls/Sheet.tsx";
import { Tape } from "../controls/Tape.tsx";
import { PAD_COUNT } from "../drumkit.ts";
import { DIVISIONS, chunkSoundDraft, displayPeaks, wavePath, newTrackCommands, padCommand, replaceSampleCommand, rootLine, windowLabel, type Chunk } from "../forge.ts";
import { loopWindow, playUrl, stopLoop } from "../forgeAudio.ts";
import { createForge, type ForgeDeps, type ForgeStore } from "../forgeStore.ts";
import { describeStep, FX_LABELS, FX_NAMES, STEP_LABELS, STEP_NAMES } from "../magic.ts";
import { headNode } from "../params.ts";
import { processRaw, uploadSample } from "../samplesApi.ts";
import { resolveSampleBytes } from "../samples.ts";
import { midiName, saveUserSound } from "../sounds.ts";
import { synthStore, useSynth } from "../store.ts";
import { StepControls } from "./MagicSheet.tsx";

const realDeps = (): ForgeDeps => ({
  process: (b) => processRaw(b),
  bytes: async (what) => {
    if ("asset" in what) return resolveSampleBytes(what.asset);
    try {
      const res = await fetch(what.url);
      return res.ok ? new Uint8Array(await res.arrayBuffer()) : undefined;
    } catch {
      return undefined;
    }
  },
  bpm: () => synthStore.getState().song.tempo[0]?.bpm ?? 145,
});

/** The waveform with the window over it: drag it (the loop plays while the finger holds), or use the fields and keys below. */
function WaveWindow({ store }: { store: ForgeStore }) {
  const s = useStore(store, (x) => x);
  const box = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState(false);
  const d = s.decoded;
  const win = store.windowLength();
  const total = d?.seconds ?? 0;
  const at = (clientX: number) => {
    const r = box.current!.getBoundingClientRect();
    return r.width <= 0 ? 0 : ((clientX - r.left) / r.width) * total - win / 2;
  };
  const hear = () => d !== undefined && loopWindow(d.channels, d.rate, store.getState().start, win);
  useEffect(() => () => stopLoop(), []);
  if (d === undefined) return null;
  const shownPeaks = displayPeaks(d.peaks);
  const w = 240;
  const path = wavePath(shownPeaks.peaks);
  const left = total === 0 ? 0 : (s.start / total) * 100;
  const width = total === 0 ? 100 : Math.min(100, (win / total) * 100);
  return (
    <div
      ref={box}
      className={`cs-forge__wave${held ? " is-held" : ""}`}
      role="slider"
      tabIndex={0}
      data-ctl="forge.wave"
      aria-label="The processed take with the grab window over it. Drag to move the window; arrow keys move it 10 ms, with Shift 1 ms."
      aria-valuemin={0}
      aria-valuemax={Math.max(0, Math.round((total - win) * 1000))}
      aria-valuenow={Math.round(s.start * 1000)}
      aria-valuetext={`Window starts at ${Math.round(s.start * 1000)} ms`}
      style={{ touchAction: "none" }}
      onPointerDown={(e: PointerEvent<HTMLDivElement>) => {
        e.currentTarget.setPointerCapture?.(e.pointerId);
        setHeld(true);
        store.setStart(at(e.clientX));
        hear();
      }}
      onPointerMove={(e) => {
        if (!held) return;
        store.setStart(at(e.clientX));
        hear();
      }}
      onPointerUp={() => {
        setHeld(false);
        stopLoop();
      }}
      onPointerCancel={() => {
        setHeld(false);
        stopLoop();
      }}
      onKeyDown={(e) => {
        if (store.nudge(e.key, e.shiftKey)) {
          e.preventDefault();
          hear();
          window.setTimeout(stopLoop, 250);
        }
      }}
    >
      <svg viewBox={`0 0 ${w} 60`} preserveAspectRatio="none" aria-hidden="true" className="cs-forge__svg" data-ctl="forge.waveform">
        <path d={path} stroke="var(--cs-alu)" strokeWidth="1" fill="none" vectorEffect="non-scaling-stroke" />
      </svg>
      {shownPeaks.silent && <span className="cs-forge__silent" data-ctl="forge.silent">This take is silent.</span>}
      <i className="cs-forge__win" data-ctl="forge.window" style={{ left: `${left}%`, width: `${width}%` }} />
    </div>
  );
}

function ChunkRow({ store, chunk, channelId }: { store: ForgeStore; chunk: Chunk; channelId: string | undefined }) {
  const song = useSynth((s) => s.song);
  const [pad, setPad] = useState(1);
  const [note, setNote] = useState<string | undefined>(undefined);
  void store;
  const samplerHere = channelId !== undefined && headNode(song.channels.find((c) => c.id === channelId) ?? ({} as never))?.module.id === "samplesynth";
  const kits = song.channels.filter((c) => headNode(c)?.module.id === "drumkit");
  const n = chunk.n;
  const edit = (label: string, cmds: Parameters<ReturnType<typeof synthStore.getState>["edit"]>[1] | undefined, done: string) => {
    if (cmds === undefined) return setNote("That could not be done.");
    setNote(synthStore.getState().edit(label, cmds) ? done : (synthStore.getState().error ?? "That could not be done."));
  };
  return (
    <li className="cs-fx__sec" data-ctl={`forge.chunk.${n}`}>
      <div className="cs-conn__head">
        <Tape size="s">{chunk.name}</Tape>
        <span className="cs-chip" data-ctl={`forge.chunk.${n}.root`}>
          {rootLine(chunk, midiName)}
        </span>
        <span className="cs-chip">{`${chunk.division} · ${Math.round(chunk.length * 1000)} ms`}</span>
      </div>
      <div className="cs-conn__mode">
        <Key ctl={`forge.chunk.${n}.play`} variant="ghost" label="Play" ariaLabel={`Play ${chunk.name}`} onClick={() => playUrl(serverApi.audioUrl(chunk.asset.id))} />
        <Key ctl={`forge.chunk.${n}.track`} label="New Sample Synth track" onClick={() => edit(`Forge ${chunk.name}`, newTrackCommands(synthStore.getState().song, chunk), "Added as a Sample Synth track with a one-bar pattern on its root note.")} />
        {samplerHere && <Key ctl={`forge.chunk.${n}.replace`} variant="ghost" label="Replace this track's sample" onClick={() => edit(`Replace sample with ${chunk.name}`, (() => { const c = replaceSampleCommand(synthStore.getState().song, channelId!, chunk); return c === undefined ? undefined : [c]; })(), "This track now plays the chunk.")} />}
        <Key
          ctl={`forge.chunk.${n}.sound`}
          variant="ghost"
          label="Save as Sound"
          onClick={() => void saveUserSound(chunkSoundDraft(chunk)).then((r) => setNote("problem" in r ? r.problem : `Saved as the Sound “${r.sound.name}”.`))}
        />
      </div>
      {kits.length > 0 && (
        <div className="cs-conn__mode">
          <label className="cs-field">
            <span className="cs-sr">Drum Kit pad</span>
            <select className="cs-conn__select" data-ctl={`forge.chunk.${n}.pad`} aria-label="Drum Kit pad" value={pad} onChange={(e) => setPad(Number(e.target.value))}>
              {Array.from({ length: PAD_COUNT }, (_, i) => (
                <option key={i} value={i + 1}>{`Pad ${i + 1}`}</option>
              ))}
            </select>
          </label>
          <Key ctl={`forge.chunk.${n}.toPad`} variant="ghost" label={`Add to the Drum Kit pad ${pad}`} onClick={() => { const c = padCommand(synthStore.getState().song, kits[0]!.id, pad, chunk); edit(`Pad ${pad} from ${chunk.name}`, c === undefined ? undefined : [c], `On pad ${pad}.`); }} />
        </div>
      )}
      {note !== undefined && (
        <p className="cs-conn__note" role="status" data-ctl={`forge.chunk.${n}.notice`}>
          {note}
        </p>
      )}
    </li>
  );
}

/** The Forge's content for a store that already has its source. `channelId`: the Sample Synth track it was opened from, if any. */
export function ForgeContent({ store, channelId }: { store: ForgeStore; channelId?: string }) {
  const s = useStore(store, (x) => x);
  const bpm = useSynth((x) => x.song.tempo[0]?.bpm ?? 145);
  const src = s.source;
  if (src === undefined) return null;
  const working = s.status === "working";
  const total = s.decoded?.seconds;
  return (
    <div className="cs-conn cs-forge" data-ctl="forge">
      <div className="cs-fx__sec" data-ctl="forge.source">
        <div className="cs-conn__head">
          <Tape size="s" ctl="forge.source.name">
            {src.title}
          </Tape>
          {(total ?? src.duration) != null && <span className="cs-chip">{`${(total ?? src.duration)!.toFixed(1)} s`}</span>}
        </div>
        <p className="cs-conn__note" data-ctl="forge.source.measured">
          {`Measured: ${src.bpm == null ? "tempo not measured" : `${src.bpm.toFixed(1)} BPM`} · ${src.key ?? "key not measured"}. The window follows the SONG's tempo, ${bpm} BPM.`}
        </p>
        <audio controls preload="metadata" src={serverApi.audioUrl(src.id)} data-ctl="forge.source.audio" aria-label={`Play ${src.title}`} style={{ width: "100%" }} />
      </div>

      <div className="cs-fx__sec" data-ctl="forge.recipe">
        <span className="cs-knob__name">Bend the whole take</span>
        {s.recipe.length === 0 ? (
          <p className="cs-conn__note" data-ctl="forge.recipe.empty">
            No steps: the take as it is. Add a step to bend, stretch, twist or reverse it.
          </p>
        ) : (
          <ol className="cs-magic__steps" aria-label="Recipe">
            {s.recipe.map((step, i) => (
              <li key={i} className="cs-fx__sec" data-ctl={`forge.step.${i + 1}`}>
                <div className="cs-magic__head">
                  <Tape size="s">{`${i + 1}. ${describeStep(step)}`}</Tape>
                  <span className="cs-magic__keys">
                    <Key ctl={`forge.up.${i + 1}`} square variant="ghost" label="↑" ariaLabel={`Move step ${i + 1} up`} disabled={i === 0} onClick={() => store.move(i, -1)} />
                    <Key ctl={`forge.down.${i + 1}`} square variant="ghost" label="↓" ariaLabel={`Move step ${i + 1} down`} disabled={i === s.recipe.length - 1} onClick={() => store.move(i, 1)} />
                    <Key ctl={`forge.remove.${i + 1}`} square variant="ghost" label="×" ariaLabel={`Remove step ${i + 1}`} onClick={() => store.remove(i)} />
                  </span>
                </div>
                {step.step === "fx" && (
                  <div className="cs-seg cs-seg--wrap" role="group" aria-label="Effect">
                    {FX_NAMES.map((n) => (
                      <Key key={n} ctl={`forge.step.${i + 1}.fx.${n}`} toggle on={step.name === n} label={FX_LABELS[n]} onClick={() => store.fx(i, n)} />
                    ))}
                  </div>
                )}
                <StepControls i={i} step={step} ctl="forge.step" onControl={(idx, c, v) => store.control(idx, c, v)} />
              </li>
            ))}
          </ol>
        )}
        <div className="cs-seg cs-seg--wrap" role="group" aria-label="Add a step">
          {STEP_NAMES.filter((n) => n !== "trim").map((n) => (
            <Key key={n} ctl={`forge.add.${n}`} variant="ghost" label={STEP_LABELS[n]} onClick={() => store.add(n)} />
          ))}
        </div>
        <Key ctl="forge.preview" label={working ? "Working…" : s.decoded === undefined ? "Preview the take" : "Preview again"} disabled={working} onClick={() => void store.preview()} />
      </div>

      {s.status === "working" && s.decoded === undefined && s.progress !== undefined && (
        <div className="cs-forge__preparing" data-ctl="forge.preparing" role="status">
          <p className="cs-conn__note">{`Preparing the take… (step ${s.progress.step} of ${s.progress.of}) ${s.progress.text}.`}</p>
          <progress max={s.progress.of} value={s.progress.step} aria-label="Preparing the take" data-ctl="forge.progress" />
        </div>
      )}
      {s.status === "error" && (
        <div className="cs-banner cs-banner--error" role="alert" data-ctl="forge.error">
          {s.message}
        </div>
      )}
      {s.notice !== undefined && (
        <p className="cs-conn__note" role="status" data-ctl="forge.notice">
          {s.notice}
        </p>
      )}

      {s.decoded !== undefined && (
        <div className="cs-fx__sec" data-ctl="forge.window.panel">
          <WaveWindow store={store} />
          <div className="cs-seg" role="group" aria-label="Window size">
            {DIVISIONS.map((d) => (
              <Key key={d} ctl={`forge.div.${d.replace("/", "-")}`} toggle on={s.division === d} label={d} onClick={() => store.setDivision(d)} />
            ))}
          </div>
          <p className="cs-conn__note" data-ctl="forge.label">
            {windowLabel(bpm, s.division)}
          </p>
          <div className="cs-conn__mode">
            <label className="cs-field">
              <span className="cs-knob__name">Start (ms)</span>
              <input className="cs-conn__select" type="number" inputMode="decimal" step={1} data-ctl="forge.start" aria-label="Window start in milliseconds" value={Math.round(s.start * 1000)} onChange={(e) => store.setStartMs(Number(e.target.value))} />
            </label>
            {([["m10", "−10", -10], ["m1", "−1", -1], ["p1", "+1", 1], ["p10", "+10", 10]] as const).map(([id, label, ms]) => (
              <Key key={id} ctl={`forge.nudge.${id}`} square label={label} ariaLabel={`Move the window ${ms} ms`} onClick={() => store.setStartMs(Math.round(s.start * 1000) + ms)} />
            ))}
          </div>
          <div className="cs-conn__mode">
            <Key
              ctl="forge.hear"
              variant="ghost"
              label="Hold to hear"
              ariaLabel="Hold to hear the window"
              extra={{ onPointerDown: () => loopWindow(s.decoded!.channels, s.decoded!.rate, s.start, store.windowLength()), onPointerUp: stopLoop, onPointerLeave: stopLoop, onPointerCancel: stopLoop }}
            />
            <Key ctl="forge.random" label="Random" onClick={() => store.random()} />
            <Key ctl="forge.back" variant="ghost" label="Back" disabled={s.picks.history.length === 0} onClick={() => store.back()} />
            <Key ctl="forge.snap" variant="ghost" label="Snap to onset" onClick={() => store.snap()} />
          </div>
          <Key ctl="forge.grab" label={working ? "Working…" : "Grab"} disabled={working} onClick={() => void store.grab()} />
        </div>
      )}

      {s.chunks.length > 0 && (
        <ul className="cs-conn__list" data-ctl="forge.chunks" aria-label="Chunks">
          {s.chunks.map((c) => (
            <ChunkRow key={c.n} store={store} chunk={c} channelId={channelId} />
          ))}
        </ul>
      )}
    </div>
  );
}

/** Choose a take: the library's sounds (each with "Forge this"), or upload one. */
function ForgePicker({ onPick }: { onPick: (a: { id: string; title: string; duration?: number | null; bpm?: number | null; key?: string | null }) => void }) {
  const [rows, setRows] = useState<Asset[] | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  useEffect(() => {
    void serverApi.assets({ limit: "100" }).then((a) => setRows(a.filter((x) => x.mime.startsWith("audio/")))).catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);
  return (
    <div className="cs-conn" data-ctl="forge.picker">
      <p className="cs-conn__note">Choose a take to forge. A few seconds of abstract sound from the designer is best.</p>
      <label className="cs-field">
        <span className="cs-knob__name">Or upload a sound</span>
        <input type="file" accept="audio/*" data-ctl="forge.upload" aria-label="Upload a sound to forge" onChange={(e) => {
          const f = e.target.files?.[0];
          if (f !== undefined) void uploadSample(f, f.name).then((m) => onPick({ id: m.asset.id, title: m.asset.title, duration: m.asset.duration })).catch((err) => setError(err instanceof Error ? err.message : String(err)));
        }} />
      </label>
      {error !== undefined && (
        <div className="cs-banner cs-banner--error" role="alert" data-ctl="forge.picker.error">
          {error}
        </div>
      )}
      {rows === undefined && error === undefined && <p className="cs-panel__msg">Reading the library…</p>}
      {rows?.length === 0 && <p className="cs-panel__msg" data-ctl="forge.picker.empty">The library has no sounds yet. Design one with + Lyria, or upload a file.</p>}
      <ul className="cs-ctx" aria-label="Takes">
        {(rows ?? []).map((a, i) => (
          <li key={a.id}>
            <Key
              ctl={`forge.pick.${i + 1}`}
              className="cs-ctx__key"
              onClick={() => onPick(a)}
              label={
                <span className="cs-ctx__text">
                  <span className="cs-ctx__label">{a.title}</span>
                  <span className="cs-ctx__hint">{`Forge this · ${a.duration == null ? "" : `${a.duration.toFixed(1)} s · `}${a.model}`}</span>
                </span>
              }
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The Forge as a full-height sheet. With a `source` it opens on it; without one it asks which take. `channelId`: the Sample Synth track it came from. */
export function ForgeSheet({ open, onClose, source, channelId }: { open: boolean; onClose: () => void; source?: { id: string; title: string; duration?: number | null; bpm?: number | null; key?: string | null }; channelId?: string }) {
  const store = useMemo(() => createForge(realDeps()), []);
  const [chosen, setChosen] = useState(source);
  const given = chosen ?? source;
  useEffect(() => {
    if (given !== undefined) store.open(given);
    return () => stopLoop();
  }, [given?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // A take shown for the first time is previewed at once (an empty recipe just converts it), so there is a waveform to grab from.
  useEffect(() => {
    if (open && given !== undefined && store.getState().decoded === undefined) void store.preview();
  }, [open, given?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Sheet open={open} onClose={onClose} label="The Forge" ctl="forge.sheet" tall title={<><Tape size="m">Forge</Tape><span className="cs-entry__sub">Grab a chunk, play it</span></>}>
      {given === undefined ? <ForgePicker onPick={setChosen} /> : <ForgeContent store={store} channelId={channelId} />}
    </Sheet>
  );
}


/** The Forge as a desk window body (DK4): the same flow as the sheet, without the sheet. */
export function ForgeBody({ channelId }: { channelId?: string }) {
  const store = useMemo(() => createForge(realDeps()), []);
  const [chosen, setChosen] = useState<{ id: string; title: string; duration?: number | null; bpm?: number | null; key?: string | null } | undefined>(undefined);
  useEffect(() => {
    if (chosen !== undefined) { store.open(chosen); if (store.getState().decoded === undefined) void store.preview(); }
    return () => stopLoop();
  }, [chosen?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return chosen === undefined ? <ForgePicker onPick={setChosen} /> : <>
    <Key ctl="forge.other" variant="ghost" label="Another take" onClick={() => { stopLoop(); setChosen(undefined); }} />
    <ForgeContent store={store} channelId={channelId} />
  </>;
}
