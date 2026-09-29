// Controls for effects in the song (inserts, sends, buses, the master), shared by the Track FX sheet
// and the Lite mixer. Each one follows the tab's rule: live values while a control is dragged
// (liveParam, to the engine), and ONE command when the gesture ends.
import { useMemo, useState, type ReactNode } from "react";
import { liveParam, setTouched } from "../audio.ts";
import { Key } from "../controls/Key.tsx";
import { Knob } from "../controls/Knob.tsx";
import { formatParam, type ParamSpec } from "../controls/logic.ts";
import { Tape } from "../controls/Tape.tsx";
import { insertBypassCommand, insertParamsCommand, ownerKey, sendCommand, type Owner } from "../fx.ts";
import { taperOf, type ControlModel } from "../layouts.ts";
import { paramValue, sendGainDb, type ParamTarget } from "../params.ts";
import { synthStore, useSynth } from "../store.ts";

/** The place where a gain-reduction or level readout goes. The engine cannot report meters to the page yet, so it says "—". */
export function MeterPlace({ ctl, label, unit }: { ctl: string; label: string; unit?: string }) {
  return (
    <div className="cs-readout" data-ctl={ctl} data-waiting="meter">
      <span className="cs-lbl">{label}</span>
      <b aria-label={`${label}: not available yet`}>—</b>
      {unit !== undefined && <span className="cs-readout__unit">{unit}</span>}
    </div>
  );
}

const nameOfOwner = (owner: Owner, fallback: string) => synthStore.getState().song.channels.find((c) => c.id === owner.id)?.name ?? synthStore.getState().song.buses.find((b) => b.id === owner.id)?.name ?? fallback;

/** One parameter of an insert effect as a knob (or a switch). `ctl` is the data-ctl id. */
export function FxKnob({ owner, node, model, ctl, size = "md" }: { owner: Owner; node: string; model: ControlModel; ctl: string; size?: "sm" | "md" }) {
  const target: ParamTarget = { kind: "insert", owner: ownerKey(owner), node, param: model.param };
  const raw = useSynth((s) => paramValue(s.song, target)) ?? model.native.default;
  const shown = raw * model.scale;
  const taper = useMemo(() => taperOf(model), [model]);
  const toSong = (v: number) => Number((v / model.scale).toFixed(6));
  const commit = (v: number) => {
    const song = synthStore.getState().song;
    const cmd = insertParamsCommand(song, owner, node, { [model.param]: toSong(v) });
    if (cmd !== undefined) synthStore.getState().edit(`${nameOfOwner(owner, owner.id)} ${model.label}`, [cmd]);
  };
  const live = (v: number) => liveParam(target, toSong(v));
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
  return <Knob ctl={ctl} label={model.label} size={size} value={shown} spec={model.spec} taper={taper} onChange={live} onCommit={commit} onTouch={setTouched} />;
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
  if (send === undefined) return null;
  const target: ParamTarget = { kind: "send", channel: channelId, bus, param: "gainDb" };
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
      <Knob
        ctl={`${ctl}.level`}
        label={`${label} level`}
        size="md"
        value={send.levelDb}
        spec={SEND_SPEC}
        // A send that is off stays silent while its level is turned: only the song changes.
        onChange={(v) => {
          if (send.on) liveParam(target, sendGainDb(vol, { levelDb: v, pre: send.pre, on: true }));
        }}
        onCommit={(v) => {
          const cmd = sendCommand(synthStore.getState().song, channelId, bus, { levelDb: v });
          if (cmd !== undefined) synthStore.getState().edit(`${name} ${label} level`, [cmd]);
        }}
        onTouch={setTouched}
      />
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
