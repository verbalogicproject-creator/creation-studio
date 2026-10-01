// The Drum Kit panel (Lite design): eight pads in 4 x 2, each with its name on tape in the channel
// colour. A tap plays the pad (a note-on through the transport, heard after the buffer, about 200 ms) and
// selects it. Below the pads, the selected pad: its waveform with S and E handles, Tune, Decay, Filter,
// Level and Pan knobs, Reverse, the choke group (none, A, B), Mute, and (later steps) Change sample and
// Add the magic.
//
// The controls are built from the module's parameter list with a layout map made for ONE pad
// (layouts.ts padLayout): the module's parameters are `pad1/tune` ... `pad8/choke`, and the label drops
// the `padN/` prefix. A parameter the map does not place lands on "More".
//
// Pad mute is the pad's saved parameter `padN/mute` (in the song, undoable); the engine silences the pad.
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { liveParam, pressNote, releaseNote, retryMissingSamples, setTouched, useAudio } from "../audio.ts";
import { useArm } from "./LiveLamp.tsx";
import { DrumRoll } from "./DrumRoll.tsx";
import { setDroll, useDroll } from "../drollui.ts";
import { IconBack } from "../controls/icons.tsx";
import { Key } from "../controls/Key.tsx";
import { Tape } from "../controls/Tape.tsx";
import { PAD_COUNT, mutedPads, padNote, padParam, padStatus, padsOf, selectPad, splitPadParam, useDrums, type PadSample } from "../drumkit.ts";
import { addDrumsCommands, lacksDrums } from "../fx.ts";
import { buildPanel, padFacts, padLayout, type ControlModel } from "../layouts.ts";
import { loadModuleFacts, useModules, type ModuleFacts } from "../modules.ts";
import { headNode, paramValue } from "../params.ts";
import { channelCap } from "../tracks.ts";
import { ContextSheet } from "../controls/ContextSheet.tsx";
import { isContextKey, useLongPress } from "../controls/longpress.ts";
import { padMenu } from "../contextmenus.ts";
import { ensureSample, useMissingSamples, useSamples } from "../samples.ts";
import { synthStore, useSynth } from "../store.ts";
import { ParamControl } from "./ParamControl.tsx";
import { QuickPlate } from "./InstrumentPanel.tsx";
import { MacroRow } from "./MacroRow.tsx";
import { SoundChip } from "./SoundSheet.tsx";
import { MagicSheet } from "./MagicSheet.tsx";
import { SamplePicker } from "./SamplePicker.tsx";
import { WavePreview } from "./WavePreview.tsx";

const LAMP_MS = 150;
const STATUS_TEXT = { empty: "+ Choose sample", missing: "Sample missing", muted: "M · MUTED", ready: "" } as const;

/** "Add drums": offered when the song has no Drum Kit. One undoable edit. */
export function AddDrums({ ctl, force }: { ctl: string; force?: boolean }) {
  const missing = useSynth((s) => lacksDrums(s.song));
  if (!(force ?? missing)) return null;
  return (
    <div className="cs-banner" data-ctl={ctl} role="status">
      This song has no drums. Adding them puts a Drum Kit with the starter sounds and a groove in the song: it is one step you can undo.
      <div className="cs-banner__actions">
        <Key ctl={`${ctl}.add`} label="Add drums" onClick={() => synthStore.getState().edit("Add drums", addDrumsCommands(synthStore.getState().song))} />
      </div>
    </div>
  );
}

/** One pad. Plays on pointer-down (touch and mouse) and on Space or Enter (a click with no pointer). */
function Pad({ n, sample, status, selected, lit, cap, onPlay, onRelease, onMenu }: { n: number; sample: PadSample | null; status: keyof typeof STATUS_TEXT; selected: boolean; lit: boolean; cap: string; onPlay: (n: number, e?: PointerEvent<HTMLButtonElement>) => void; onRelease: (n: number) => void; onMenu: (n: number) => void }) {
  const press = useLongPress(() => onMenu(n));
  const name = sample?.name ?? (sample === null ? `Pad ${n}` : sample.asset.id);
  const words = status === "ready" ? "" : `, ${status === "empty" ? "empty" : status === "missing" ? "sample missing" : "muted"}`;
  return (
    <button
      type="button"
      className={`cs-pad cs-pad--${status}${selected ? " is-selected" : ""}${lit ? " is-lit" : ""}`}
      data-ctl={`drums.pad.${n}`}
      aria-pressed={selected}
      aria-label={`Pad ${n}, ${name}${words}${lit ? ", playing" : ""}`}
      onPointerDown={(e) => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        onPlay(n, e);
        press.handlers.onPointerDown(e);
      }}
      onPointerMove={press.handlers.onPointerMove}
      onPointerUp={(e) => {
        press.handlers.onPointerUp();
        onRelease(n);
      }}
      onPointerCancel={() => {
        press.handlers.onPointerCancel();
        onRelease(n);
      }}
      onPointerLeave={press.handlers.onPointerLeave}
      onContextMenu={press.handlers.onContextMenu}
      onKeyDown={(e) => {
        // The context-menu key or Shift+F10 on a focused pad opens the same menu.
        if (isContextKey(e)) {
          e.preventDefault();
          onMenu(n);
        }
      }}
      onClick={(e) => {
        // A click with no pointer behind it is the keyboard: Space or Enter.
        if (e.detail === 0) onPlay(n);
      }}
    >
      <i className={`cs-pad__stripe cs-cap-${cap}`} aria-hidden="true" />
      <i className="cs-pad__lamp" aria-hidden="true" />
      <Tape size="s" tilt={n % 2 === 0 ? 2 : 1}>
        {name}
      </Tape>
      <span className="cs-pad__note">{status === "ready" ? `note ${padNote(n)}` : STATUS_TEXT[status]}</span>
    </button>
  );
}

/** The panel for facts already in hand (or not yet: undefined shows a waiting line). `onBack` adds a back key. */
export function DrumKitPanelView({ channelId, index, onBack, facts }: { channelId: string; index: number; onBack?: () => void; facts: ModuleFacts | undefined }) {
  const channel = useSynth((s) => s.song.channels.find((c) => c.id === channelId));
  const song = useSynth((s) => s.song);
  const selected = useDrums((s) => s.selected);
  const view = useDroll((s) => s.view);
  const missing = useMissingSamples();
  const info = useSamples((s) => s.info);
  const [lit, setLit] = useState<number | undefined>(undefined);
  const [picking, setPicking] = useState(false);
  const [magic, setMagic] = useState(false);
  const [menuPad, setMenuPad] = useState<number | undefined>(undefined);
  const timer = useRef(0);
  const pads = useMemo(() => padsOf(song, channelId), [song, channelId]);
  const muted = useMemo(() => mutedPads(song, channelId), [song, channelId]);
  const cap = channel === undefined ? "red" : channelCap(channel, index);
  const ids = pads.map((p) => p?.asset.id ?? "").join("|");
  // Measure every pad's sample once (its waveform, and whether it can be had at all).
  useEffect(() => {
    for (const p of pads) if (p !== null) void ensureSample(p.asset.id);
  }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const audio = useAudio((s) => s.status);
  useArm(channelId); // the Drum Kit is played by hand while its tab is on screen

  const model = useMemo(() => (facts === undefined ? undefined : buildPanel(padFacts(facts, selected), padLayout(selected))), [facts, selected]);
  const plate = (id: string) => model?.plates.find((p) => p.id === id);
  const by = (id: string, name: string): ControlModel | undefined => plate(id)?.controls.find((c) => splitPadParam(c.param)?.[1] === name);

  if (channel === undefined) return <p className="cs-panel__msg">That channel is no longer in the song.</p>;

  const play = (n: number, e?: PointerEvent<HTMLButtonElement>) => {
    selectPad(n);
    setLit(n);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setLit(undefined), LAMP_MS);
    // Velocity from where the pad is hit: near the top is louder (60 to 127); a key press plays at 100.
    let velocity = 100;
    if (e !== undefined) {
      const r = e.currentTarget.getBoundingClientRect();
      if (r.height > 0) velocity = Math.round(60 + 67 * (1 - Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))));
    }
    void pressNote(channelId, padNote(n), velocity);
    // An empty pad, or one whose sample is gone, asks for a sound.
    if (pads[n - 1] === null || missing.includes(pads[n - 1]!.asset.id)) setPicking(true);
  };

  const sample = pads[selected - 1] ?? null;
  const isMuted = muted.includes(selected);
  /** Mute is the pad's saved parameter: one command, so it is saved with the song and undoes. */
  const toggleMute = (pad: number) => synthStore.getState().setInstrumentParam(channelId, padParam(pad, "mute"), muted.includes(pad) ? 0 : 1);
  const setValue = (param: string, value: number) => {
    liveParam({ kind: "instrument", channel: channelId, param }, value);
    synthStore.getState().setInstrumentParam(channelId, param, value);
  };
  const reverse = by("play", "reverse");
  const choke = by("play", "choke");
  const reverseOn = reverse === undefined ? false : (paramValue(song, { kind: "instrument", channel: channelId, param: reverse.param }) ?? 0) >= 0.5;
  const chokeValue = choke === undefined ? 0 : Math.round(paramValue(song, { kind: "instrument", channel: channelId, param: choke.param }) ?? 0);
  const more = plate("more");

  return (
    <section className="cs-panel cs-drums" data-ctl="view.drums" aria-label="Drum Kit">
      <div className="cs-panel__bar">
        {onBack !== undefined && <Key ctl="drums.back" variant="ghost" icon={<IconBack />} label="Rack" ariaLabel="Back to the Rack" onClick={onBack} />}
        <i className={`cs-row__cap cs-cap-${cap}`} aria-hidden="true" />
        <Tape size="m" ctl="drums.channel">
          {channel.name}
        </Tape>
        <span className="cs-panel__ch">Drum Kit · {PAD_COUNT} pads</span>
        <SoundChip channelId={channelId} moduleId="drumkit" />
      </div>
      <div className="cs-seg cs-drums__views" role="group" aria-label="Drums view" data-ctl="drums.view">
        <Key ctl="drums.view.pads" toggle on={view === "pads"} label="Pads" ariaLabel="Pads: play and set up the eight pads" onClick={() => setDroll({ view: "pads" })} />
        <Key ctl="drums.view.roll" toggle on={view === "roll"} label="Roll" ariaLabel="Roll: write the drums as steps on a grid" onClick={() => setDroll({ view: "roll" })} />
      </div>
      {view === "roll" ? (
        <div className="cs-panel__body" data-ctl="drums.rollbody">
          <DrumRoll onSelectPad={selectPad} onPadMenu={(n) => { selectPad(n); setMenuPad(n); }} />
        </div>
      ) : (
      <div className="cs-panel__body" data-ctl="drums.body">
        {audio !== "ready" && (
          <p className="cs-fx__none" data-ctl="drums.audio">
            The pads make sound once the audio has started: tap a pad, or Play.
          </p>
        )}
        <div className="cs-pads" role="group" aria-label="Pads">
          {pads.map((p, i) => (
            <Pad key={i} n={i + 1} sample={p} status={padStatus(p, missing, muted.includes(i + 1))} selected={selected === i + 1} lit={lit === i + 1} cap={cap} onPlay={play} onRelease={(k) => releaseNote(channelId, padNote(k))} onMenu={(n) => { selectPad(n); setMenuPad(n); }} />
          ))}
        </div>
        {pads.some((p) => p !== null && missing.includes(p.asset.id)) && (
          <div className="cs-banner cs-banner--error" role="alert" data-ctl="drums.lost">
            Some pad samples could not be loaded, so those pads are silent.
            <div className="cs-banner__actions">
              <Key ctl="drums.retry" label="Retry" ariaLabel="Ask for the missing pad samples again (playing carries on)" onClick={() => void retryMissingSamples()} />
            </div>
          </div>
        )}

        {model !== undefined && <QuickPlate channelId={channelId} controls={model.quick} cap={cap} ctlPrefix="drums.quick" />}
        {model !== undefined && <MacroRow channelId={channelId} />}

        <section className="cs-plate cs-pl cs-pl--wide" data-ctl="drums.selected" aria-label={`Pad ${selected}`}>
          <header className="cs-pl__head">
            <Tape size="s">
              Pad {selected} · {sample?.name ?? "empty"}
            </Tape>
            <Key ctl="drums.change" variant="ghost" label="Change sample" ariaLabel={`Change the sample of pad ${selected}`} onClick={() => setPicking(true)} />
            <Key ctl="drums.magic" variant="ghost" label="Add the magic" ariaLabel={`Add the magic to pad ${selected}: process its sound`} disabled={sample === null} title={sample === null ? "Choose a sample first" : undefined} onClick={() => setMagic(true)} />
            <Key ctl="drums.mute" toggle tone="yellow" on={isMuted} label="Mute" ariaLabel={`Mute pad ${selected} for listening`} title="Silences the pad; saved with the song" onClick={() => toggleMute(selected)} />
          </header>
          {model === undefined ? (
            <p className="cs-panel__msg" role="status" data-ctl="drums.status">
              Reading the module&apos;s parameters…
            </p>
          ) : (
            <>
              <WavePreview channelId={channelId} pad={selected} peaks={sample === null ? undefined : info[sample.asset.id]?.peaks} />
              <div className="cs-pl__row">
                {(["start", "end"] as const).map((n) => {
                  const m = by("region", n);
                  return m === undefined ? null : <ParamControl key={m.param} channelId={channelId} model={{ ...m, control: "entry" }} cap={cap} ctl={`drums.field.${n}`} />;
                })}
              </div>
              <div className="cs-pl__row">
                {plate("sound")?.controls.map((m) => (
                  <ParamControl key={m.param} channelId={channelId} model={m} cap={cap} ctl={`drums.knob.${splitPadParam(m.param)?.[1] ?? m.param}`} />
                ))}
              </div>
              <div className="cs-pl__row cs-drums__keys">
                {reverse !== undefined && <Key ctl="drums.reverse" toggle on={reverseOn} label="Reverse" onClick={() => setValue(reverse.param, reverseOn ? 0 : 1)} />}
                {choke !== undefined && (
                  <div className="cs-seg" role="group" aria-label="Choke group">
                    <Key ctl="drums.choke.none" toggle on={chokeValue === 0} label="No choke" onClick={() => setValue(choke.param, 0)} />
                    <Key ctl="drums.choke.a" toggle on={chokeValue === 1} label="A" ariaLabel="Choke group A" onClick={() => setValue(choke.param, 1)} />
                    <Key ctl="drums.choke.b" toggle on={chokeValue === 2} label="B" ariaLabel="Choke group B" onClick={() => setValue(choke.param, 2)} />
                  </div>
                )}
              </div>
              {more !== undefined && (
                <div className="cs-pl__row" data-ctl="drums.more">
                  {more.controls.map((m) => (
                    <ParamControl key={m.param} channelId={channelId} model={m} cap={cap} ctl={`drums.knob.${splitPadParam(m.param)?.[1] ?? m.param}`} />
                  ))}
                </div>
              )}
            </>
          )}
        </section>
      </div>
      )}
      <ContextSheet
        open={menuPad !== undefined}
        onClose={() => setMenuPad(undefined)}
        ctl="pad.menu"
        title={menuPad === undefined ? "Pad" : `Pad ${menuPad}`}
        subtitle={menuPad === undefined ? undefined : (pads[menuPad - 1]?.name ?? "empty")}
        items={
          menuPad === undefined
            ? []
            : padMenu({
                channelId,
                pad: menuPad,
                muted: muted.includes(menuPad),
                chokeValue: Math.round(paramValue(song, { kind: "instrument", channel: channelId, param: padParam(menuPad, "choke") }) ?? 0),
                onChangeSample: () => setPicking(true),
                onMagic: () => setMagic(true),
                onMute: () => toggleMute(menuPad),
              })
        }
      />
      <MagicSheet open={magic} onClose={() => setMagic(false)} channelId={channelId} pad={selected} />
      <SamplePicker open={picking} onClose={() => setPicking(false)} channelId={channelId} pad={selected} />
    </section>
  );
}

export function DrumKitPanel({ channelId, index, onBack }: { channelId: string; index: number; onBack?: () => void }) {
  const facts = useModules((s) => s.facts.drumkit);
  useEffect(() => void loadModuleFacts(["drumkit"]), []);
  return <DrumKitPanelView channelId={channelId} index={index} onBack={onBack} facts={facts} />;
}

/** The Drums view: the song's Drum Kit, or the offer to add one. */
export function DrumsView() {
  const channels = useSynth((s) => s.song.channels);
  const at = channels.findIndex((c) => headNode(c)?.module.id === "drumkit");
  if (at < 0) {
    return (
      <section className="cs-panel" data-ctl="view.drums" aria-label="Drum Kit">
        <AddDrums ctl="drums.none" force />
      </section>
    );
  }
  return <DrumKitPanel channelId={channels[at]!.id} index={at} />;
}
