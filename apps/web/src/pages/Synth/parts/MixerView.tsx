// The Lite mixer (Mixer tab): ONE strip at a time in portrait, with a strip selector for the channels,
// the two return buses (reverb, delay) and the master.
//   channel  volume fader, pan, mute, solo, the FX key (opens the Track FX sheet), a level-meter place
//   return   volume, mute and the effect's main controls (reverb: Decay, Damping, Pre-delay, Low cut,
//            Level; delay: note value, Feedback, Ping-pong, the two feedback filters, Level)
//   master   volume, the limiter (Ceiling, Release, a gain-reduction place), and MONO and DIM
// MONO and DIM are monitoring only (monitor.ts): they never change the song or the export.
// Level meters and gain reduction wait for the engine to report meters; their places show "—".
import { useEffect, useMemo, useState } from "react";
import { liveParam, setTouched } from "../audio.ts";
import { faderMenu, knobMenu } from "../contextmenus.ts";
import { useRing } from "../bayui.ts";
import { STRIP_FACTS } from "../bay.ts";
import { controlFor } from "../layouts.ts";
import { Wire } from "./Wire.tsx";
import { Fader } from "../controls/Fader.tsx";
import { formatParam } from "../controls/logic.ts";
import { Key } from "../controls/Key.tsx";
import { Stepper } from "../controls/Stepper.tsx";
import { Knob } from "../controls/Knob.tsx";
import type { ParamSpec } from "../controls/logic.ts";
import { Tape } from "../controls/Tape.tsx";
import { DELAY_SYNC_NAMES, LIMITER_NODE, busCommand, insertParamsCommand, masterVolumeCommand, swapReverbCommands } from "../fx.ts";
import { DELAY_ITEMS, DELAY_TIME_ITEM, LIMITER_ITEMS, REVERB_LAYOUTS, REVERB_MODULES, REVERB_NAMES, controlsFor, isReverbModule, type ReverbModule } from "../fxlayouts.ts";
import { DIM_DB, setDim, setMono, useMonitor } from "../monitor.ts";
import { loadModuleFacts, useModules, type ModuleFacts } from "../modules.ts";
import { VOLUME_DB, effectiveMute, instrumentLabel, paramValue } from "../params.ts";
import { channelCap } from "../tracks.ts";
import { synthStore, useSynth } from "../store.ts";
import { Disclosure, FxKnob, MeterPlace } from "./FxControls.tsx";
import { FitLamp } from "./FitLamp.tsx";
import { AddLiteEffects, TrackFxSheet } from "./TrackFxSheet.tsx";

const PAN_SPEC: ParamSpec = { min: -100, max: 100, unit: "%", default: 0, step: 1, pageStep: 10 };
const MASTER_ID = "master";
const FADER_HEIGHT = 200;

/** Pan as words beside the knob: "L 30", "C", "R 20". */
const panText = (pan: number) => (Math.round(pan * 100) === 0 ? "C" : `${pan < 0 ? "L" : "R"} ${Math.abs(Math.round(pan * 100))}`);

function ChannelStrip({ channelId, index, onFx }: { channelId: string; index: number; onFx: () => void }) {
  const channel = useSynth((s) => s.song.channels.find((c) => c.id === channelId));
  const silenced = useSynth((s) => effectiveMute(s.song, channelId));
  const volTarget = { kind: "strip", owner: channelId, param: "volDb" } as const;
  const panTarget = { kind: "strip", owner: channelId, param: "pan" } as const;
  const volRing = useRing(volTarget, 1, channel?.volDb ?? 0);
  const panRing = useRing(panTarget, 100, (channel?.pan ?? 0) * 100);
  if (channel === undefined) return null;
  const cap = channelCap(channel, index);
  const panModel = controlFor(STRIP_FACTS.pan, { param: "pan", label: "Pan", percent: true });
  return (
    <div className={`cs-strip${silenced ? " is-dim" : ""}`} data-ctl="mixer.strip" data-strip={channelId}>
      <div className="cs-strip__head">
        <Tape size="m" ctl="mixer.strip.name">{channel.name}</Tape>
        <span className="cs-row__inst">{instrumentLabel(channel)}</span>
        <FitLamp channelId={channelId} />
      </div>
      <div className="cs-strip__body">
        <Wire target={volTarget}>
        <Fader
          ctl="mixer.volume"
          label={`Volume ${channel.name}`}
          cap={cap}
          height={FADER_HEIGHT}
          value={channel.volDb}
          spec={VOLUME_DB}
          onChange={(v) => liveParam({ kind: "strip", channel: channelId, param: "gainDb" }, v)}
          onCommit={(v) => synthStore.getState().setChannelVolume(channelId, v)}
          onTouch={setTouched}
          modulation={volRing === undefined ? undefined : { min: volRing.min, max: volRing.max }}
          menu={({ openEntry }) => faderMenu({ spec: VOLUME_DB, shown: channel.volDb, format: (v) => formatParam(v, VOLUME_DB), onChange: (v) => liveParam({ kind: "strip", channel: channelId, param: "gainDb" }, v), onCommit: (v) => synthStore.getState().setChannelVolume(channelId, v), openEntry, bay: { target: volTarget, param: STRIP_FACTS.volDb, label: `${channel.name} volume`, home: channelId } })}
        />
        </Wire>
        <div className="cs-strip__side">
          <Wire target={panTarget}>
          <Knob
            ctl="mixer.pan"
            label={`Pan ${panText(channel.pan)}`}
            size="md"
            value={channel.pan * 100}
            spec={PAN_SPEC}
            onChange={(v) => liveParam({ kind: "strip", channel: channelId, param: "pan" }, v / 100)}
            onCommit={(v) => synthStore.getState().setChannelPan(channelId, v / 100)}
            onTouch={setTouched}
            modulation={panRing}
            menu={({ openEntry }) => knobMenu({ target: panTarget, home: channelId, model: panModel, shown: channel.pan * 100, onChange: (v) => liveParam({ kind: "strip", channel: channelId, param: "pan" }, v / 100), onCommit: (v) => synthStore.getState().setChannelPan(channelId, v / 100), openEntry })}
          />
          </Wire>
          <div className="cs-strip__keys">
            <Key ctl="mixer.mute" toggle tone="yellow" square on={channel.mute} label="M" ariaLabel={`Mute ${channel.name}`} onClick={() => synthStore.getState().setChannelMute(channelId, !channel.mute)} />
            <Key ctl="mixer.solo" toggle tone="white" square on={channel.solo} label="S" ariaLabel={`Solo ${channel.name}`} onClick={() => synthStore.getState().setChannelSolo(channelId, !channel.solo)} />
            <Key ctl="mixer.fx" label="FX" ariaLabel={`Open the track effects of ${channel.name}`} onClick={onFx} />
          </div>
          <MeterPlace ctl="mixer.meter" label="Level" unit="dB" source={{ kind: "strip", target: { kind: "strip", channel: channelId, param: "gainDb" } }} />
        </div>
      </div>
    </div>
  );
}

/** The delay's note value as a stepper (eleven keys wrapped over several lines on a 360 px phone): a minus key, the note value's name, a plus key. */
function DelaySync({ owner, node }: { owner: string; node: string }) {
  const value = useSynth((s) => paramValue(s.song, { kind: "insert", owner, node, param: "sync" })) ?? 4;
  return (
    <Stepper
      ctl="mixer.delay.sync"
      label="Delay note value"
      names={DELAY_SYNC_NAMES}
      value={value}
      onChange={(n) => {
        liveParam({ kind: "insert", owner, node, param: "sync" }, n);
        const cmd = insertParamsCommand(synthStore.getState().song, { kind: "bus", id: owner }, node, { sync: n });
        if (cmd !== undefined) synthStore.getState().edit(`Delay ${DELAY_SYNC_NAMES[n]}`, [cmd]);
      }}
    />
  );
}

function BusStrip({ busId, given }: { busId: string; given?: Record<string, ModuleFacts> }) {
  const bus = useSynth((s) => s.song.buses.find((b) => b.id === busId));
  const reverbNode = bus?.inserts.nodes.find((n) => isReverbModule(n.module.id));
  const reverbId: ReverbModule = reverbNode !== undefined && isReverbModule(reverbNode.module.id) ? reverbNode.module.id : "room";
  const storedReverb = useModules((s) => s.facts[reverbId]);
  const storedDelay = useModules((s) => s.facts.delay);
  const reverbFacts = given?.[reverbId] ?? storedReverb;
  const delayFacts = given?.delay ?? storedDelay;
  const delay = bus?.inserts.nodes.find((n) => n.module.id === "delay");
  const syncValue = useSynth((s) => (delay === undefined ? 4 : (paramValue(s.song, { kind: "insert", owner: busId, node: delay.id, param: "sync" }) ?? 4)));
  const reverb = useMemo(() => controlsFor(reverbFacts, REVERB_LAYOUTS[reverbId].main), [reverbFacts, reverbId]);
  const reverbMore = useMemo(() => controlsFor(reverbFacts, REVERB_LAYOUTS[reverbId].more), [reverbFacts, reverbId]);
  const delayControls = useMemo(() => controlsFor(delayFacts, DELAY_ITEMS), [delayFacts]);
  const delayTime = useMemo(() => controlsFor(delayFacts, [DELAY_TIME_ITEM]), [delayFacts]);
  const busVolTarget = { kind: "strip", owner: busId, param: "volDb" } as const;
  const busRing = useRing(busVolTarget, 1, bus?.volDb ?? 0);
  if (bus === undefined) return null;
  const owner = { kind: "bus", id: busId } as const;
  return (
    <div className="cs-strip" data-ctl="mixer.strip" data-strip={busId}>
      <div className="cs-strip__head">
        <Tape size="m" ctl="mixer.strip.name">{bus.name}</Tape>
        <span className="cs-row__inst">return bus</span>
      </div>
      <div className="cs-strip__body">
        <Wire target={busVolTarget}>
        <Fader
          ctl="mixer.volume"
          label={`Volume ${bus.name}`}
          cap="green"
          height={FADER_HEIGHT}
          value={bus.volDb}
          spec={VOLUME_DB}
          onChange={(v) => liveParam({ kind: "bus", bus: busId, param: "gainDb" }, v)}
          onCommit={(v) => {
            const cmd = busCommand(synthStore.getState().song, busId, { volDb: v });
            if (cmd !== undefined) synthStore.getState().edit(`${bus.name} volume`, [cmd]);
          }}
          onTouch={setTouched}
          modulation={busRing === undefined ? undefined : { min: busRing.min, max: busRing.max }}
          menu={({ openEntry }) =>
            faderMenu({
              bay: { target: busVolTarget, param: STRIP_FACTS.volDb, label: `${bus.name} level` },
              spec: VOLUME_DB,
              shown: bus.volDb,
              format: (v) => formatParam(v, VOLUME_DB),
              onChange: (v) => liveParam({ kind: "bus", bus: busId, param: "gainDb" }, v),
              onCommit: (v) => {
                const cmd = busCommand(synthStore.getState().song, busId, { volDb: v });
                if (cmd !== undefined) synthStore.getState().edit(`${bus.name} volume`, [cmd]);
              },
              openEntry,
            })
          }
        />
        </Wire>
        <div className="cs-strip__side">
          <div className="cs-strip__keys">
            <Key
              ctl="mixer.mute"
              toggle
              tone="yellow"
              square
              on={bus.mute}
              label="M"
              ariaLabel={`Mute ${bus.name}`}
              onClick={() => {
                const cmd = busCommand(synthStore.getState().song, busId, { mute: !bus.mute });
                if (cmd !== undefined) synthStore.getState().edit(`${bus.name} ${bus.mute ? "unmute" : "mute"}`, [cmd]);
              }}
            />
          </div>
          <MeterPlace ctl="mixer.meter" label="Level" unit="dB" source={{ kind: "strip", target: { kind: "bus", bus: busId, param: "gainDb" } }} />
        </div>
      </div>
      {reverbNode !== undefined && (
        <section className="cs-fx__sec" data-ctl="mixer.reverb" aria-label="Reverb" data-module={reverbId}>
          <h3 className="cs-fx__h"><Tape size="s">Reverb</Tape></h3>
          <div className="cs-seg" role="group" aria-label="Reverb type" data-ctl="mixer.reverb.type">
            {REVERB_MODULES.map((m) => (
              <Key
                key={m}
                ctl={`mixer.reverb.type.${m}`}
                toggle
                on={m === reverbId}
                label={REVERB_NAMES[m]}
                ariaLabel={`Reverb type ${REVERB_NAMES[m]}`}
                onClick={() => {
                  const cmds = swapReverbCommands(synthStore.getState().song, busId, m);
                  if (cmds !== undefined) synthStore.getState().edit(`Reverb ${REVERB_NAMES[m]}`, cmds);
                }}
              />
            ))}
          </div>
          <div className="cs-fx__row">
            {reverb.map((m) => (
              <FxKnob key={m.param} owner={owner} node={reverbNode.id} model={m} ctl={`mixer.reverb.${m.param}`} />
            ))}
          </div>
          {reverbMore.length > 0 && (
            <Disclosure ctl="mixer.reverb.more" label="More">
              <div className="cs-fx__row">
                {reverbMore.map((m) => (
                  <FxKnob key={m.param} owner={owner} node={reverbNode.id} model={m} ctl={`mixer.reverb.${m.param}`} size="sm" />
                ))}
              </div>
            </Disclosure>
          )}
        </section>
      )}
      {delay !== undefined && (
        <section className="cs-fx__sec" data-ctl="mixer.delay" aria-label="Delay">
          <h3 className="cs-fx__h"><Tape size="s">Delay</Tape></h3>
          <DelaySync owner={busId} node={delay.id} />
          <div className="cs-fx__row">
            {Math.round(syncValue) === 0 && delayTime.map((m) => <FxKnob key={m.param} owner={owner} node={delay.id} model={m} ctl={`mixer.delay.${m.param}`} />)}
            {delayControls.map((m) => (
              <FxKnob key={m.param} owner={owner} node={delay.id} model={m} ctl={`mixer.delay.${m.param}`} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function MasterStrip({ given }: { given?: Record<string, ModuleFacts> }) {
  const vol = useSynth((s) => s.song.master.volDb);
  const masterTarget = { kind: "strip", owner: "master", param: "volDb" } as const;
  const masterRing = useRing(masterTarget, 1, vol);
  const hasLimiter = useSynth((s) => s.song.master.inserts.nodes.some((n) => n.id === LIMITER_NODE));
  const storedLim = useModules((s) => s.facts.limiter);
  const limFacts = given?.limiter ?? storedLim;
  const limiter = useMemo(() => controlsFor(limFacts, LIMITER_ITEMS), [limFacts]);
  const mono = useMonitor((s) => s.mono);
  const dim = useMonitor((s) => s.dim);
  const owner = { kind: "master", id: MASTER_ID } as const;
  return (
    <div className="cs-strip" data-ctl="mixer.strip" data-strip={MASTER_ID}>
      <div className="cs-strip__head">
        <Tape size="m" ctl="mixer.strip.name">Master</Tape>
        <span className="cs-row__inst">output</span>
      </div>
      <div className="cs-strip__body">
        <Wire target={masterTarget}>
        <Fader
          ctl="mixer.volume"
          label="Volume Master"
          cap="white"
          height={FADER_HEIGHT}
          value={vol}
          spec={VOLUME_DB}
          onChange={(v) => liveParam({ kind: "master", param: "gainDb" }, v)}
          onCommit={(v) => synthStore.getState().edit("Master volume", [masterVolumeCommand(synthStore.getState().song, v)])}
          onTouch={setTouched}
          modulation={masterRing === undefined ? undefined : { min: masterRing.min, max: masterRing.max }}
          menu={({ openEntry }) =>
            faderMenu({
              bay: { target: masterTarget, param: STRIP_FACTS.volDb, label: "Master level" },
              spec: VOLUME_DB,
              shown: vol,
              format: (v) => formatParam(v, VOLUME_DB),
              onChange: (v) => liveParam({ kind: "master", param: "gainDb" }, v),
              onCommit: (v) => synthStore.getState().edit("Master volume", [masterVolumeCommand(synthStore.getState().song, v)]),
              openEntry,
            })
          }
        />
        </Wire>
        <div className="cs-strip__side">
          <div className="cs-strip__keys">
            <Key ctl="mixer.mono" toggle on={mono} label="Mono" ariaLabel={`Mono monitoring ${mono ? "on" : "off"}`} onClick={() => setMono(!mono)} />
            <Key ctl="mixer.dim" toggle on={dim} label="Dim" ariaLabel={`Dim ${dim ? "on" : "off"}`} onClick={() => setDim(!dim)} />
          </div>
          <MeterPlace ctl="mixer.meter" label="Level" unit="dB" source={{ kind: "strip", target: { kind: "master", param: "gainDb" } }} />
        </div>
      </div>
      <p className="cs-fx__none" data-ctl="mixer.monitor.note">Mono and Dim ({DIM_DB} dB) are for listening only. They do not change the song or the export.</p>
      {hasLimiter && (
        <section className="cs-fx__sec" data-ctl="mixer.limiter" aria-label="Limiter">
          <h3 className="cs-fx__h"><Tape size="s">Limiter</Tape></h3>
          <div className="cs-fx__row">
            {limiter.map((m) => (
              <FxKnob key={m.param} owner={owner} node={LIMITER_NODE} model={m} ctl={`mixer.limiter.${m.param}`} />
            ))}
            <MeterPlace ctl="mixer.limiter.reduction" label="Gain reduction" unit="dB" source={{ kind: "reduction", owner: "master", node: LIMITER_NODE }} />
          </div>
        </section>
      )}
    </div>
  );
}

/** `initial` picks the strip shown first; `facts` lets a test pass descriptors in (the view otherwise reads the loaded ones). */
export function MixerView({ initial, facts }: { initial?: string; facts?: Record<string, ModuleFacts> }) {
  const channels = useSynth((s) => s.song.channels);
  const buses = useSynth((s) => s.song.buses);
  const [picked, setPicked] = useState<string | undefined>(initial);
  const [fxFor, setFxFor] = useState<string | undefined>(undefined);
  useEffect(() => void loadModuleFacts(["room", "zita", "space", "delay", "limiter", "eq3", "comp"]), []);
  const returns = buses.filter((b) => b.kind === "return");
  const ids = [...channels.map((c) => c.id), ...returns.map((b) => b.id), MASTER_ID];
  const selected = picked !== undefined && ids.includes(picked) ? picked : ids[0]!;
  const chIndex = channels.findIndex((c) => c.id === selected);
  return (
    <section className="cs-mx" aria-label="Mixer" data-ctl="view.mixer">
      <AddLiteEffects ctl="mixer.lite" />
      <nav className="cs-mx__sel" aria-label="Strips" data-ctl="mixer.select">
        {channels.map((c) => (
          <StripKey key={c.id} id={c.id} label={c.name} selected={selected === c.id} onPick={setPicked} />
        ))}
        {returns.map((b) => (
          <StripKey key={b.id} id={b.id} label={b.name} selected={selected === b.id} onPick={setPicked} />
        ))}
        <StripKey id={MASTER_ID} label="Master" selected={selected === MASTER_ID} onPick={setPicked} />
      </nav>
      {chIndex >= 0 ? <ChannelStrip channelId={selected} index={chIndex} onFx={() => setFxFor(selected)} /> : selected === MASTER_ID ? <MasterStrip given={facts} /> : <BusStrip busId={selected} given={facts} />}
      <TrackFxSheet channelId={fxFor} open={fxFor !== undefined} onClose={() => setFxFor(undefined)} />
    </section>
  );
}

function StripKey({ id, label, selected, onPick }: { id: string; label: string; selected: boolean; onPick: (id: string) => void }) {
  return (
    <button type="button" className={`cs-mx__key${selected ? " is-on" : ""}`} data-ctl={`mixer.select.${id}`} aria-pressed={selected} onClick={() => onPick(id)}>
      {label}
    </button>
  );
}
