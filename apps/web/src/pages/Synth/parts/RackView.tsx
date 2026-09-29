// The Rack, minimal version: one row per channel with its colour cap, name on tape, Mute and Solo
// keys and a volume fader; the bass also has a Cutoff knob. This proves the primitives against the
// real engine. Task B3 builds the real Rack and the instrument panels on top of it.
//
// Each control sends live values to the engine (liveParam) and commits ONE edit to the song when
// the gesture ends (one undo step). Undo and redo reach the engine through audio.ts.
import type { Channel } from "@creation-studio/synth";
import { liveParam, setTouched } from "../audio.ts";
import { Fader } from "../controls/Fader.tsx";
import { Key } from "../controls/Key.tsx";
import { Knob } from "../controls/Knob.tsx";
import { Tape } from "../controls/Tape.tsx";
import { RACK_PARAMS, VOLUME_DB, capOf, effectiveMute, headNode, instrumentLabel, paramValue } from "../params.ts";
import { synthStore, useSynth } from "../store.ts";

function InstrumentKnob({ channelId, param }: { channelId: string; param: string }) {
  const moduleId = useSynth((s) => {
    const c = s.song.channels.find((x) => x.id === channelId);
    return c === undefined ? undefined : headNode(c)?.module.id;
  });
  const spec = moduleId === undefined ? undefined : RACK_PARAMS[moduleId]?.[param];
  const value = useSynth((s) => paramValue(s.song, { kind: "instrument", channel: channelId, param }));
  if (spec === undefined) return null;
  return (
    <Knob
      ctl={`channel.${channelId}.${param}`}
      label={spec.label}
      size="sm"
      value={value ?? spec.default}
      spec={spec}
      onChange={(v) => liveParam({ kind: "instrument", channel: channelId, param }, v)}
      onCommit={(v) => synthStore.getState().setInstrumentParam(channelId, param, v)}
      onTouch={setTouched}
    />
  );
}

function ChannelRow({ channel, index }: { channel: Channel; index: number }) {
  const cap = capOf(index);
  const silenced = useSynth((s) => effectiveMute(s.song, channel.id));
  const id = channel.id;
  const params = Object.keys(RACK_PARAMS[headNode(channel)?.module.id ?? ""] ?? {});
  return (
    <div className={`cs-row${silenced ? " is-dim" : ""}`} data-ctl={`channel.${id}`}>
      <div className="cs-row__top">
        <i className={`cs-row__cap cs-cap-${cap}`} aria-hidden="true" />
        <span className="cs-row__num" aria-hidden="true">
          {index + 1}
        </span>
        <Tape size="m" tilt={index % 2 === 0 ? 1 : 2}>
          {channel.name}
        </Tape>
        <span className="cs-row__inst">{instrumentLabel(channel)}</span>
        <Key ctl={`channel.${id}.mute`} toggle tone="yellow" square on={channel.mute} label="M" ariaLabel={`Mute ${channel.name}`} onClick={() => synthStore.getState().setChannelMute(id, !channel.mute)} />
        <Key ctl={`channel.${id}.solo`} toggle tone="white" square on={channel.solo} label="S" ariaLabel={`Solo ${channel.name}`} onClick={() => synthStore.getState().setChannelSolo(id, !channel.solo)} />
      </div>
      <div className="cs-row__bottom">
        <Fader
          ctl={`channel.${id}.volume`}
          label={`Volume ${channel.name}`}
          orientation="horizontal"
          cap={cap}
          value={channel.volDb}
          spec={VOLUME_DB}
          onChange={(v) => liveParam({ kind: "strip", channel: id, param: "gainDb" }, v)}
          onCommit={(v) => synthStore.getState().setChannelVolume(id, v)}
          onTouch={setTouched}
        />
        {params.map((param) => (
          <InstrumentKnob key={param} channelId={id} param={param} />
        ))}
      </div>
    </div>
  );
}

export function RackView() {
  const channels = useSynth((s) => s.song.channels);
  return (
    <section className="cs-rack" aria-label="Channel rack" data-ctl="view.rack">
      <div className="cs-sec">
        <h2 className="cs-h2">Channel rack {"·"} {channels.length}</h2>
      </div>
      {channels.map((c, i) => (
        <ChannelRow key={c.id} channel={c} index={i} />
      ))}
    </section>
  );
}
