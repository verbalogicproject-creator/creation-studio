// The Rack (the design's Lite Rack): a budget line, then one row per channel with its colour cap,
// number, name on tape, instrument, Mute and Solo, a volume mini-fader, and a key that opens the
// instrument's panel. Opening a panel replaces the list with that panel (a page, not a sheet), and
// its Rack key comes back.
//
// Each control sends live values to the engine (liveParam) and commits ONE edit to the song when
// the gesture ends (one undo step). Undo and redo reach the engine through audio.ts.
//
// Solo is not a saved mute: the song keeps each channel's own `mute` and `solo` flags, and what the
// engine plays is derived from them (effectiveMute in params.ts, the same rule as the engine's
// compiler): a channel is silent when it is muted, or when some channel is soloed and it is not.
import { useEffect, useMemo, useState } from "react";
import type { Channel } from "@creation-studio/synth";
import { liveParam, setTouched } from "../audio.ts";
import { budgetDetail, budgetFill, budgetText, estimateBudget, formatPercent, moduleIdsOf } from "../budget.ts";
import { faderMenu } from "../contextmenus.ts";
import { Fader } from "../controls/Fader.tsx";
import { formatParam } from "../controls/logic.ts";
import { IconKnob } from "../controls/icons.tsx";
import { Key } from "../controls/Key.tsx";
import { Tape } from "../controls/Tape.tsx";
import { loadModuleFacts, useModules } from "../modules.ts";
import { VOLUME_DB, capOf, effectiveMute, headNode, instrumentLabel } from "../params.ts";
import { synthStore, useSynth } from "../store.ts";
import { DrumKitPanel } from "./DrumKitPanel.tsx";
import { InstrumentPanel } from "./InstrumentPanel.tsx";
import { TrackFxSheet } from "./TrackFxSheet.tsx";
import { AddDrums } from "./DrumKitPanel.tsx";

/** The estimated CPU of the song: voices in use × each module's measured cost per voice (descriptor.json). */
export function BudgetLine() {
  const song = useSynth((s) => s.song);
  const facts = useModules((s) => s.facts);
  const budget = useMemo(() => estimateBudget(song, facts), [song, facts]);
  const fill = budgetFill(budget);
  return (
    <div className="cs-budget" data-ctl="rack.budget" role="status" aria-label={`Estimated CPU: ${budgetText(budget)}`}>
      <span className="cs-lbl">Budget</span>
      <div className="cs-budget__bar" aria-hidden="true">
        <i style={{ width: `${Math.max(fill * 100, budget.total === undefined || budget.total === 0 ? 0 : 2)}%` }} />
      </div>
      <span className="cs-budget__num" data-ctl="rack.budget.total">
        {formatPercent(budget.total)}
      </span>
      <span className="cs-budget__text" data-ctl="rack.budget.text">
        {budget.total === undefined ? "" : "of one core · "}
        {budgetDetail(budget)}
      </span>
    </div>
  );
}

function ChannelRow({ channel, index, onOpen, onFx }: { channel: Channel; index: number; onOpen: () => void; onFx: () => void }) {
  const cap = capOf(index);
  const silenced = useSynth((s) => effectiveMute(s.song, channel.id));
  const id = channel.id;
  const hasInstrument = headNode(channel) !== undefined;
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
          menu={({ openEntry }) => faderMenu({ spec: VOLUME_DB, shown: channel.volDb, format: (v) => formatParam(v, VOLUME_DB), onChange: (v) => liveParam({ kind: "strip", channel: id, param: "gainDb" }, v), onCommit: (v) => synthStore.getState().setChannelVolume(id, v), openEntry })}
        />
        {silenced && !channel.mute && (
          <span className="cs-row__tag" data-ctl={`channel.${id}.silent`}>
            silent (solo)
          </span>
        )}
        <Key ctl={`channel.${id}.fx`} className="cs-row__open" label="FX" ariaLabel={`Open the track effects of ${channel.name}`} onClick={onFx} />
        <Key ctl={`channel.${id}.open`} className="cs-row__sound" icon={<IconKnob />} label="Sound" ariaLabel={`Open the ${instrumentLabel(channel)} panel of ${channel.name}`} disabled={!hasInstrument} title={hasInstrument ? undefined : "This channel has no instrument"} onClick={onOpen} />
      </div>
    </div>
  );
}

export function RackView() {
  const channels = useSynth((s) => s.song.channels);
  const [open, setOpen] = useState<string | undefined>(undefined);
  const [fxFor, setFxFor] = useState<string | undefined>(undefined);
  // Read the descriptors of every module in the song once: the budget line and the panels use them.
  const modules = useSynth((s) => moduleIdsOf(s.song).join(","));
  useEffect(() => {
    if (modules !== "") void loadModuleFacts(modules.split(","));
  }, [modules]);

  const at = open === undefined ? -1 : channels.findIndex((c) => c.id === open);
  if (open !== undefined && at >= 0) {
    // The Drum Kit has its own panel (pads, waveform, sample picker); every other instrument is built from its parameter list.
    return headNode(channels[at]!)?.module.id === "drumkit" ? <DrumKitPanel channelId={open} index={at} onBack={() => setOpen(undefined)} /> : <InstrumentPanel channelId={open} index={at} onBack={() => setOpen(undefined)} />;
  }

  return (
    <section className="cs-rack" aria-label="Channel rack" data-ctl="view.rack">
      <div className="cs-sec">
        <h2 className="cs-h2">
          Tracks {"·"} {channels.length}
        </h2>
      </div>
      <AddDrums ctl="rack.drums" />
      <BudgetLine />
      {channels.map((c, i) => (
        <ChannelRow key={c.id} channel={c} index={i} onOpen={() => setOpen(c.id)} onFx={() => setFxFor(c.id)} />
      ))}
      <TrackFxSheet channelId={fxFor} open={fxFor !== undefined} onClose={() => setFxFor(undefined)} />
    </section>
  );
}
