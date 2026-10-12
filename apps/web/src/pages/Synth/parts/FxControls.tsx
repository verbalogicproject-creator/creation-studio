// Controls for effects in the song (inserts, sends, buses, the master), shared by the Track FX sheet
// and the Lite mixer. Each one follows the tab's rule: live values while a control is dragged
// (liveParam, to the engine), and ONE command when the gesture ends.
import { useMemo, useState, type ReactNode } from "react";
import { liveParam, setTouched } from "../audio.ts";
import { dbText, reductionReadout, useMeter, type MeterSource } from "../meters.ts";
import { Key } from "../controls/Key.tsx";
import { Knob } from "../controls/Knob.tsx";
import { formatParam, type ParamSpec } from "../controls/logic.ts";
import { Tape } from "../controls/Tape.tsx";
import { insertBypassCommand, insertParamsCommand, ownerKey, sendCommand, type Owner } from "../fx.ts";
import { useRing } from "../bayui.ts";
import { knobMenu } from "../contextmenus.ts";
import { STRIP_FACTS } from "../bay.ts";
import { controlFor, taperOf, type ControlModel } from "../layouts.ts";
import { baseValue, sendGainDb, type ParamTarget } from "../params.ts";
import { useAppliedValue } from "../applied.ts";
import { synthStore, useSynth } from "../store.ts";
import { Wire } from "./Wire.tsx";

/**
 * A meter readout: live when the engine reports it (a strip's level, the compressor's or limiter's gain
 * reduction), "—" while it does not (audio not started, no such unit, or no source given, as for the duck).
 * The value is always text; a small bar and the word CLIP go with it. `unit` is shown only while waiting.
 */
export function MeterPlace({ ctl, label, unit, source }: { ctl: string; label: string; unit?: string; source?: MeterSource }) {
  const r = useMeter(source);
  return (
    <div className={`cs-readout${r?.kind === "level" && r.clip ? " is-clip" : ""}`} data-ctl={ctl} data-waiting={r === undefined ? "meter" : undefined} data-live={r === undefined ? undefined : r.kind}>
      <span className="cs-lbl">{label}</span>
      <b aria-label={r === undefined ? `${label}: not available` : `${label}: ${dbText(r.db)}`}>{r === undefined ? "—" : dbText(r.db)}</b>
      {r === undefined && unit !== undefined && <span className="cs-readout__unit">{unit}</span>}
      {r !== undefined && (
        <i className="cs-readout__bar" aria-hidden="true">
          <u style={{ width: `${Math.round(r.fill * 100)}%` }} />
        </i>
      )}
      {r?.kind === "level" && <span className="cs-readout__clip">{r.clip ? "CLIP" : "OK"}</span>}
    </div>
  );
}

/** The strip meter of an owner: the level after its inserts, which tells whether the insert had anything to work on. */
export const levelSourceOf = (owner: Owner): MeterSource =>
  ({ kind: "strip", target: owner.kind === "channel" ? { kind: "strip", channel: owner.id, param: "gainDb" } : owner.kind === "bus" ? { kind: "bus", bus: owner.id, param: "gainDb" } : { kind: "master", param: "gainDb" } });

/**
 * A compressor's gain reduction, live, for a keyed compressor (a duck): read from its `reduction` meter, never written. With no signal on the strip the meter's
 * reading is not trusted (it reads 0.99 on silence): the place says "No signal" instead of a full reduction.
 */
export function ReductionPlace({ ctl, label, owner, node }: { ctl: string; label: string; owner: Owner; node: string }) {
  const reduction = useMeter({ kind: "reduction", owner: ownerKey(owner), node });
  const level = useMeter(levelSourceOf(owner));
  const r = reductionReadout(reduction, level);
  return (
    <div className="cs-readout" data-ctl={ctl} data-waiting={r.kind === "waiting" ? "meter" : undefined} data-live={r.kind === "reduction" ? "reduction" : undefined} data-signal={r.kind === "nosignal" ? "none" : undefined}>
      <span className="cs-lbl">{label}</span>
      <b aria-label={r.kind === "reduction" ? `${label}: ${dbText(r.db)}` : r.kind === "nosignal" ? `${label}: no signal` : `${label}: not available`}>{r.kind === "reduction" ? dbText(r.db) : r.kind === "nosignal" ? "No signal" : "—"}</b>
      {r.kind === "reduction" && <i className="cs-readout__bar" aria-hidden="true"><u style={{ width: `${Math.round(r.fill * 100)}%` }} /></i>}
    </div>
  );
}

const nameOfOwner = (owner: Owner, fallback: string) => synthStore.getState().song.channels.find((c) => c.id === owner.id)?.name ?? synthStore.getState().song.buses.find((b) => b.id === owner.id)?.name ?? fallback;

/** One parameter of an insert effect as a knob (or a switch). `ctl` is the data-ctl id. */
export function FxKnob(props: { owner: Owner; node: string; model: ControlModel; ctl: string; size?: "sm" | "md" }) {
  // Wiring mode (wire.ts): the knob is a socket for the effect parameter it edits.
  return (
    <Wire target={{ kind: "insert", owner: ownerKey(props.owner), node: props.node, param: props.model.param }}>
      <FxKnobBody {...props} />
    </Wire>
  );
}

function FxKnobBody({ owner, node, model, ctl, size = "md" }: { owner: Owner; node: string; model: ControlModel; ctl: string; size?: "sm" | "md" }) {
  const target: ParamTarget = { kind: "insert", owner: ownerKey(owner), node, param: model.param };
  const raw = useSynth((s) => baseValue(s.song, target)) ?? model.native.default;
  const cabled = useSynth((s) => s.song.connections.some((c) => c.on && c.target.kind === "insert" && c.target.owner === ownerKey(owner) && c.target.node === node && c.target.param === model.param));
  const applied = useAppliedValue(cabled ? `${ownerKey(owner)}/${node}` : undefined, model.param);
  const shown = raw * model.scale;
  const taper = useMemo(() => taperOf(model), [model]);
  const toSong = (v: number) => Number((v / model.scale).toFixed(6));
  const commit = (v: number) => {
    const song = synthStore.getState().song;
    const cmd = insertParamsCommand(song, owner, node, { [model.param]: toSong(v) });
    if (cmd !== undefined) synthStore.getState().edit(`${nameOfOwner(owner, owner.id)} ${model.label}`, [cmd]);
  };
  const live = (v: number) => liveParam(target, toSong(v));
  const cableTarget = { kind: "insert", owner: ownerKey(owner), node, param: model.param } as const;
  const ring = useRing(cableTarget, model.scale, applied === undefined ? shown : applied * model.scale);
  if (model.control === "switch") {
    const on = shown >= (model.spec.min + model.spec.max) / 2;
    return (
      <Key
        ctl={ctl}
        toggle
        on={on}
        label={model.label}
        onClick={() => {
          const next = on ? model.spec.min : model.spec.max;
          live(next);
          commit(next);
        }}
      />
    );
  }
  return (
    <Knob
      ctl={ctl}
      label={model.label}
      size={size}
      value={shown}
      spec={model.spec}
      taper={taper}
      onChange={live}
      onCommit={commit}
      onTouch={setTouched}
      modulation={ring}
      menu={({ openEntry }) => knobMenu({ target: cableTarget, home: owner.kind === "channel" ? owner.id : undefined, model, shown, onChange: live, onCommit: commit, openEntry })}
    />
  );
}

/** An on/off key for an insert: on = not bypassed. The node and its values stay in the song; switching rebuilds the engine graph. */
export function InsertToggle({ owner, node, ctl, label }: { owner: Owner; node: string; ctl: string; label: string }) {
  const bypass = useSynth((s) => {
    const patch = owner.kind === "master" ? s.song.master.inserts : (owner.kind === "channel" ? s.song.channels.find((c) => c.id === owner.id) : s.song.buses.find((b) => b.id === owner.id))?.inserts;
    return patch?.nodes.find((n) => n.id === node)?.bypass;
  });
  if (bypass === undefined) return null;
  return (
    <Key
      ctl={ctl}
      toggle
      on={!bypass}
      label={label}
      ariaLabel={`${label} ${bypass ? "off" : "on"}`}
      onClick={() => {
        const cmd = insertBypassCommand(synthStore.getState().song, owner, node, !bypass);
        if (cmd !== undefined) synthStore.getState().edit(`${nameOfOwner(owner, owner.id)} ${label} ${bypass ? "on" : "off"}`, [cmd]);
      }}
    />
  );
}

const SEND_SPEC: ParamSpec = { min: -60, max: 6, unit: "dB", default: -12, step: 0.5, fineStep: 0.1, pageStep: 3 };

/** A send: an on/off key and a level knob. Off keeps the level (the schema's `on` flag). */
export function SendControl({ channelId, bus, label, ctl }: { channelId: string; bus: string; label: string; ctl: string }) {
  const send = useSynth((s) => s.song.channels.find((c) => c.id === channelId)?.sends.find((x) => x.bus === bus));
  const vol = useSynth((s) => s.song.channels.find((c) => c.id === channelId)?.volDb ?? 0);
  const name = useSynth((s) => s.song.channels.find((c) => c.id === channelId)?.name ?? channelId);
  const cableTarget = { kind: "strip", owner: channelId, param: "sendLevel", bus } as const;
  const ring = useRing(cableTarget, 1, send?.levelDb ?? 0);
  if (send === undefined) return null;
  const target: ParamTarget = { kind: "send", channel: channelId, bus, param: "gainDb" };
  const levelModel = controlFor(STRIP_FACTS.sendLevel, { param: "sendLevel", label: `${label} level` });
  const liveLevel = (v: number) => {
    if (send.on) liveParam(target, sendGainDb(vol, { levelDb: v, pre: send.pre, on: true }));
  };
  const commitLevel = (v: number) => {
    const cmd = sendCommand(synthStore.getState().song, channelId, bus, { levelDb: v });
    if (cmd !== undefined) synthStore.getState().edit(`${name} ${label} level`, [cmd]);
  };
  return (
    <div className={`cs-send${send.on ? "" : " is-off"}`} data-ctl={ctl}>
      <Key
        ctl={`${ctl}.on`}
        toggle
        on={send.on}
        label={label}
        ariaLabel={`${label} send ${send.on ? "on" : "off"}`}
        onClick={() => {
          const cmd = sendCommand(synthStore.getState().song, channelId, bus, { on: !send.on });
          if (cmd !== undefined) synthStore.getState().edit(`${name} ${label} ${send.on ? "off" : "on"}`, [cmd]);
        }}
      />
      <Wire target={cableTarget}>
      <Knob
        ctl={`${ctl}.level`}
        label={`${label} level`}
        size="md"
        value={send.levelDb}
        spec={SEND_SPEC}
        // A send that is off stays silent while its level is turned: only the song changes.
        onChange={liveLevel}
        onCommit={commitLevel}
        onTouch={setTouched}
        modulation={ring}
        menu={({ openEntry }) => knobMenu({ target: cableTarget, home: channelId, model: levelModel, shown: send.levelDb, onChange: liveLevel, onCommit: commitLevel, openEntry })}
      />
      </Wire>
    </div>
  );
}

/** A collapsible group ("Freq", "More"): a disclosure key with aria-expanded. */
export function Disclosure({ ctl, label, children }: { ctl: string; label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="cs-disc">
      <button type="button" className="cs-disc__key" data-ctl={ctl} aria-expanded={open} onClick={() => setOpen(!open)}>
        <span aria-hidden="true">{open ? "▾" : "▸"}</span> {label}
      </button>
      {open && <div className="cs-disc__body">{children}</div>}
    </div>
  );
}

/** A value on tape that is only a readout. */
export const ValueTape = ({ spec, value }: { spec: ParamSpec; value: number }) => <Tape size="s">{formatParam(value, spec)}</Tape>;
