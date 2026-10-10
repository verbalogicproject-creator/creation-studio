// One control of an instrument panel, made from a ControlModel (layouts.ts): a Knob, a Fader, a
// switch or a typed-entry field. The song holds the parameter in the module's own units; a percent
// control shows it × 100. While a control is dragged its value goes to the engine (liveParam); the
// song is edited once when the gesture ends, as everywhere else in the tab.
import { useMemo, useState } from "react";
import { liveParam, setTouched } from "../audio.ts";
import { Fader } from "../controls/Fader.tsx";
import { Key } from "../controls/Key.tsx";
import { Stepper } from "../controls/Stepper.tsx";
import { Knob } from "../controls/Knob.tsx";
import { formatParam } from "../controls/logic.ts";
import { NumberEntry, type EntryPreset } from "../controls/NumberEntry.tsx";
import { nearestNote } from "../controls/note.ts";
import { Tape } from "../controls/Tape.tsx";
import { taperOf, type ControlModel } from "../layouts.ts";
import { knobMenu } from "../contextmenus.ts";
import { useRing, type Ring } from "../bayui.ts";
import { baseValue, type Cap } from "../params.ts";
import { useAppliedValue } from "../applied.ts";
import { synthStore, useSynth } from "../store.ts";
import { Wire } from "./Wire.tsx";

/** "Snap to G1": a preset key for a pitch, set to the nearest note's own frequency. */
function snapPreset(model: ControlModel, value: number): EntryPreset[] | undefined {
  if (model.spec.unit !== "Hz" || model.spec.note !== "show") return undefined;
  const near = nearestNote(value);
  return near === undefined ? undefined : [{ label: `Snap to ${near.name}`, value: near.hz }];
}

export type ParamControlProps = {
  channelId: string;
  model: ControlModel;
  cap: Cap;
  /** data-ctl of the control; by default `panel.<channel>.<param>`. */
  ctl?: string;
};

/** The song's value of this parameter in the control's display units (percent × 100). */
export function useShown(channelId: string, model: ControlModel): number {
  const raw = useSynth((s) => baseValue(s.song, { kind: "instrument", channel: channelId, param: model.param }));
  return (raw ?? model.native.default) * model.scale;
}

/** The reach of the cables on an instrument parameter (every source: the song's table), in the control's display units, for the knob's ring; undefined when it has none. */
export function useModulation(channelId: string, model: ControlModel, shown: number): Ring | undefined {
  const key = useSynth((s) => { const node = s.song.channels.find((c) => c.id === channelId)?.instrument?.nodes[0]; return node ? `${channelId}/${node.id}` : undefined; });
  const cabled = useSynth((s) => s.song.connections.some((c) => c.on && c.target.kind === "instrument" && c.target.channel === channelId && c.target.param === model.param));
  const applied = useAppliedValue(cabled ? key : undefined, model.param);
  return useRing({ kind: "instrument", channel: channelId, param: model.param }, model.scale, applied === undefined ? shown : applied * model.scale);
}

export function ParamControl(props: ParamControlProps) {
  // Wiring mode (wire.ts): the control is a socket for the parameter it edits.
  return (
    <Wire target={{ kind: "instrument", channel: props.channelId, param: props.model.param }}>
      <ParamControlBody {...props} />
    </Wire>
  );
}

function ParamControlBody({ channelId, model, cap, ctl: given }: ParamControlProps) {
  const shown = useShown(channelId, model);
  const taper = useMemo(() => taperOf(model), [model]);
  const target = { kind: "instrument", channel: channelId, param: model.param } as const;
  const ctl = given ?? `panel.${channelId}.${model.param}`;
  const toSong = (v: number) => Number((v / model.scale).toFixed(6));
  const onChange = (v: number) => liveParam(target, toSong(v));
  const onCommit = (v: number) => synthStore.getState().setInstrumentParam(channelId, model.param, toSong(v));

  const menu = ({ openEntry }: { openEntry: () => void }) => knobMenu({ channelId, model, shown, onChange, onCommit, openEntry });
  const modulation = useModulation(channelId, model, shown);
  if (model.control === "fader") {
    return <Fader ctl={ctl} label={model.label} orientation="horizontal" cap={cap} value={shown} spec={model.spec} taper={taper} onChange={onChange} onCommit={onCommit} onTouch={setTouched} menu={menu} />;
  }
  if (model.control === "switch") {
    const on = shown >= (model.spec.min + model.spec.max) / 2;
    const flip = () => {
      const next = on ? model.spec.min : model.spec.max;
      onChange(next);
      onCommit(next);
    };
    return <Key ctl={ctl} toggle on={on} label={model.label} onClick={flip} />;
  }
  if (model.control === "stepper" && model.choices !== undefined) {
    return <Stepper ctl={ctl} label={model.label} names={model.choices} value={shown} min={model.native.min} onChange={(v) => { onChange(v); onCommit(v); }} />;
  }
  if (model.control === "steps" && model.choices !== undefined) {
    const at = Math.round(shown), base = model.native.min;
    return (
      <div className="cs-field cs-steps" data-ctl={ctl} role="group" aria-label={model.label}>
        <span className="cs-knob__name">{model.label}</span>
        <div className="cs-seg cs-seg--wrap">
          {model.choices.map((text, i) => (
            <Key
              key={text}
              ctl={`${ctl}.${i}`}
              toggle
              on={at === base + i}
              label={text}
              ariaLabel={`${model.label}: ${text}`}
              onClick={() => {
                onChange(base + i);
                onCommit(base + i);
              }}
            />
          ))}
        </div>
      </div>
    );
  }
  if (model.control === "entry") return <EntryField ctl={ctl} model={model} shown={shown} taper={taper} onChange={onChange} onCommit={onCommit} />;
  return <Knob ctl={ctl} label={model.label} size="md" value={shown} spec={model.spec} taper={taper} onChange={onChange} onCommit={onCommit} onTouch={setTouched} entryPresets={snapPreset(model, shown)} menu={menu} modulation={modulation} />;
}

/** A parameter shown only as its value on tape; tapping opens number entry. For values that are typed more than turned. */
export function EntryField({ ctl, model, shown, taper, onChange, onCommit, presets }: { ctl: string; model: ControlModel; shown: number; taper: ReturnType<typeof taperOf>; onChange: (v: number) => void; onCommit: (v: number) => void; /** Extra keys in the entry sheet (default: Snap to note for a pitch). */ presets?: EntryPreset[] }) {
  const [open, setOpen] = useState(false);
  const text = formatParam(shown, model.spec);
  return (
    <div className="cs-field">
      <span className="cs-knob__name">{model.label}</span>
      <Tape size="s" ctl={`${ctl}.value`} onClick={() => setOpen(true)} ariaLabel={`${model.label} ${text}. Tap to type a value.`}>
        {text}
      </Tape>
      <NumberEntry
        open={open}
        ctl={ctl}
        title={model.label}
        subtitle="value"
        value={shown}
        spec={model.spec}
        taper={taper}
        presets={presets ?? snapPreset(model, shown)}
        onSet={(v) => {
          setOpen(false);
          if (v === shown) return;
          setTouched(true);
          onChange(v);
          onCommit(v);
          setTouched(false);
        }}
        onClose={() => setOpen(false)}
      />
    </div>
  );
}
