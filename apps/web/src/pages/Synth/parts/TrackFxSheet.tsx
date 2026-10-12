import { fromParams } from "../proeq/model.ts";
import { CHARACTERS, TYPES, curve as filterCurve, fromParams as filterFromParams } from "../profilter/model.ts";
import { response } from "../proeq/response.ts";
import { useAudio } from "../audio.ts";
import { addHqFx } from "../hqfx.ts";
import { openHqFx } from "../hqfxui.ts";
// The Track FX sheet (Lite design): a bottom sheet for one channel with its EQ, its sends to the
// shared reverb and delay, the duck from the kick, and (where the channel has one) the compressor.
// Opened from a Rack row's FX key, later from a mixer strip.
//
// A song made before the Lite effects has none of this: the sheet says so and offers "Add the Lite
// effects", one undoable edit. Nothing is added silently.
//
// Gain-reduction numbers wait for the engine to report meters: the places are marked and show "—".
import { useEffect, useMemo } from "react";
import { eqPath, EQ_DEFAULTS, EQ_RANGE_DB, type EqParams } from "../eqcurve.ts";
import { Key } from "../controls/Key.tsx";
import { Knob } from "../controls/Knob.tsx";
import { Sheet } from "../controls/Sheet.tsx";
import { Tape } from "../controls/Tape.tsx";
import { setTouched } from "../audio.ts";
import { COMP_MAIN_ITEMS, COMP_MORE_ITEMS, EQ_FREQ_ITEMS, EQ_GAIN_ITEMS, controlsFor } from "../fxlayouts.ts";
import { COMP_NODE, DEFAULT_DUCK_DB, isKeyedComp, DELAY_BUS, EQ_NODE, REVERB_BUS, duckCommand, lacksLiteEffects, liteEffectsCommands, useFxMemory } from "../fx.ts";
import { loadModuleFacts, useModules, type ModuleFacts } from "../modules.ts";
import { paramValue } from "../params.ts";
import { instrumentLabel } from "../params.ts";
import { synthStore, useSynth } from "../store.ts";
import { Disclosure, FxKnob, InsertToggle, MeterPlace, ReductionPlace, SendControl } from "./FxControls.tsx";
import { VowelSection } from "./VowelSection.tsx";
import type { ParamSpec } from "../controls/logic.ts";

const FX_MODULES = ["eq3", "comp", "room", "zita", "space", "delay", "limiter", "vowel", "proeq", "profilter"];
const DUCK_SPEC: ParamSpec = { min: 0, max: 24, unit: "dB", default: 3, step: 0.5, fineStep: 0.1, pageStep: 3, depth: true };

/** The "add the Lite effects" offer, shown when the song lacks them. Also used by the mixer. */
export function AddLiteEffects({ ctl, missing: given }: { ctl: string; missing?: boolean }) {
  const stored = useSynth((s) => lacksLiteEffects(s.song));
  const missing = given ?? stored;
  if (!missing) return null;
  return (
    <div className="cs-banner" data-ctl={ctl} role="status">
      This song was made before the Lite effects (reverb, delay, EQ, limiter). Adding them changes the song: it is one step you can undo.
      <div className="cs-banner__actions">
        <Key ctl={`${ctl}.add`} label="Add the Lite effects" onClick={() => synthStore.getState().edit("Add the Lite effects", liteEffectsCommands(synthStore.getState().song))} />
      </div>
    </div>
  );
}

function EqSection({ channelId, given }: { channelId: string; given?: ModuleFacts }) {
  const stored = useModules((s) => s.facts.eq3);
  const facts = given ?? stored;
  const owner = { kind: "channel", id: channelId } as const;
  const params = useSynth((s) => s.song.channels.find((c) => c.id === channelId)?.inserts.nodes.find((n) => n.id === EQ_NODE)?.state.params);
  const has = useSynth((s) => s.song.channels.find((c) => c.id === channelId)?.inserts.nodes.some((n) => n.id === EQ_NODE) ?? false);
  const gains = useMemo(() => controlsFor(facts, EQ_GAIN_ITEMS), [facts]);
  const freqs = useMemo(() => controlsFor(facts, EQ_FREQ_ITEMS), [facts]);
  const song = useSynth((s) => s.song);
  const eq: EqParams = { ...EQ_DEFAULTS };
  for (const k of Object.keys(EQ_DEFAULTS) as (keyof EqParams)[]) eq[k] = params?.[k] ?? paramValue(song, { kind: "insert", owner: channelId, node: EQ_NODE, param: k }) ?? EQ_DEFAULTS[k];
  if (!has) return <p className="cs-fx__none" data-ctl="fx.eq.none">No EQ on this channel yet.</p>;
  return (
    <section className="cs-fx__sec" data-ctl="fx.eq" aria-label="EQ">
      <h3 className="cs-fx__h"><Tape size="s">EQ</Tape></h3>
      <div className="cs-eq">
        <svg className="cs-eq__curve" viewBox="0 0 360 64" preserveAspectRatio="none" role="img" aria-label={`EQ curve: low ${eq.low_gain} dB, mid ${eq.mid_gain} dB, high ${eq.high_gain} dB`} data-ctl="fx.eq.curve">
          <line className="cs-eq__zero" x1="0" y1="32" x2="360" y2="32" />
          <path className="cs-eq__line" d={eqPath(eq, 360, 64)} />
          <text className="cs-eq__scale" x="4" y="10">+{EQ_RANGE_DB}</text>
          <text className="cs-eq__scale" x="4" y="62">−{EQ_RANGE_DB}</text>
        </svg>
        <div className="cs-fx__row">
          {gains.map((m) => (
            <FxKnob key={m.param} owner={owner} node={EQ_NODE} model={m} ctl={`fx.eq.${m.param}`} />
          ))}
        </div>
      </div>
      <Disclosure ctl="fx.eq.freq" label="Freq">
        <div className="cs-fx__row">
          {freqs.map((m) => (
            <FxKnob key={m.param} owner={owner} node={EQ_NODE} model={m} ctl={`fx.eq.${m.param}`} size="sm" />
          ))}
        </div>
      </Disclosure>
    </section>
  );
}

function SendsSection({ channelId }: { channelId: string }) {
  const hasVerb = useSynth((s) => s.song.buses.some((b) => b.id === REVERB_BUS));
  const hasDelay = useSynth((s) => s.song.buses.some((b) => b.id === DELAY_BUS));
  const sends = useSynth((s) => s.song.channels.find((c) => c.id === channelId)?.sends.map((x) => x.bus).join(",") ?? "");
  const mine = sends.split(",");
  return (
    <section className="cs-fx__sec" data-ctl="fx.sends" aria-label="Sends">
      <h3 className="cs-fx__h"><Tape size="s">Sends</Tape></h3>
      {(hasVerb && mine.includes(REVERB_BUS)) || (hasDelay && mine.includes(DELAY_BUS)) ? (
        <div className="cs-fx__row cs-fx__row--sends">
          {hasVerb && mine.includes(REVERB_BUS) && <SendControl channelId={channelId} bus={REVERB_BUS} label="Reverb" ctl="fx.send.reverb" />}
          {hasDelay && mine.includes(DELAY_BUS) && <SendControl channelId={channelId} bus={DELAY_BUS} label="Delay" ctl="fx.send.delay" />}
        </div>
      ) : (
        <p className="cs-fx__none" data-ctl="fx.sends.none">No reverb or delay send on this channel yet.</p>
      )}
    </section>
  );
}

function DuckSection({ channelId }: { channelId: string }) {
  const duck = useSynth((s) => s.song.channels.find((c) => c.id === channelId)?.duckFrom);
  const sourceName = useSynth((s) => s.song.channels.find((c) => c.id === s.song.channels.find((x) => x.id === channelId)?.duckFrom?.channel)?.name);
  const name = useSynth((s) => s.song.channels.find((c) => c.id === channelId)?.name ?? channelId);
  const keyedComp = useSynth((s) => s.song.channels.find((c) => c.id === channelId)?.inserts.nodes.find(isKeyedComp)?.id);
  if (duck === undefined) return null;
  const on = duck.depthDb > 0;
  const set = (depthDb: number, label: string) => {
    const cmd = duckCommand(synthStore.getState().song, channelId, { depthDb });
    if (cmd !== undefined) synthStore.getState().edit(`${name} ${label}`, [cmd]);
  };
  return (
    <section className="cs-fx__sec" data-ctl="fx.duck" aria-label="Duck">
      <h3 className="cs-fx__h"><Tape size="s">Duck</Tape></h3>
      <div className="cs-fx__row cs-fx__row--duck">
        <Key
          ctl="fx.duck.on"
          toggle
          on={on}
          label="Duck"
          ariaLabel={`Duck ${on ? "on" : "off"}`}
          onClick={() => {
            if (on) {
              useFxMemory.setState((s) => ({ duckDepth: { ...s.duckDepth, [channelId]: duck.depthDb } }));
              set(0, "duck off");
            } else set(useFxMemory.getState().duckDepth[channelId] ?? DEFAULT_DUCK_DB, "duck on");
          }}
        />
        <Knob ctl="fx.duck.amount" label="Amount" size="md" value={duck.depthDb} spec={DUCK_SPEC} onCommit={(v) => set(v, "duck amount")} onTouch={setTouched} />
        <div className="cs-fx__ducked">
          <span data-ctl="fx.duck.text">{on ? `Ducked by ${sourceName ?? duck.channel}` : `Duck off (was from ${sourceName ?? duck.channel})`}</span>
          {keyedComp !== undefined
            ? <ReductionPlace ctl="fx.duck.reduction" label="Reduction" owner={{ kind: "channel", id: channelId }} node={keyedComp} />
            : <MeterPlace ctl="fx.duck.reduction" label="Reduction" unit="dB" />}
        </div>
      </div>
    </section>
  );
}

function CompSection({ channelId, given }: { channelId: string; given?: ModuleFacts }) {
  const stored = useModules((s) => s.facts.comp);
  const facts = given ?? stored;
  const has = useSynth((s) => s.song.channels.find((c) => c.id === channelId)?.inserts.nodes.some((n) => n.id === COMP_NODE) ?? false);
  const main = useMemo(() => controlsFor(facts, COMP_MAIN_ITEMS), [facts]);
  const more = useMemo(() => controlsFor(facts, COMP_MORE_ITEMS), [facts]);
  if (!has) return null;
  const owner = { kind: "channel", id: channelId } as const;
  return (
    <section className="cs-fx__sec" data-ctl="fx.comp" aria-label="Compressor">
      <h3 className="cs-fx__h"><Tape size="s">Compressor</Tape></h3>
      <div className="cs-fx__row cs-fx__row--comp">
        <InsertToggle owner={owner} node={COMP_NODE} ctl="fx.comp.on" label="Comp" />
        <ReductionPlace ctl="fx.comp.reduction" label="Gain reduction" owner={owner} node={COMP_NODE} />
      </div>
      <div className="cs-fx__row">
        {main.map((m) => (
          <FxKnob key={m.param} owner={owner} node={COMP_NODE} model={m} ctl={`fx.comp.${m.param}`} />
        ))}
      </div>
      <Disclosure ctl="fx.comp.more" label="More">
        <div className="cs-fx__row">
          {more.map((m) => (
            <FxKnob key={m.param} owner={owner} node={COMP_NODE} model={m} ctl={`fx.comp.${m.param}`} size="sm" />
          ))}
        </div>
      </Disclosure>
    </section>
  );
}

function ProEqQuick({ channelId }: { channelId: string }) {
  const nodes = useSynth(s => s.song.channels.find(c => c.id === channelId)?.inserts.nodes);
  const sr = useAudio(s => s.sampleRate) ?? 48000;
  const owner = { kind: "channel", id: channelId } as const;
  const eqs = nodes?.filter(n => n.module.id === "proeq") ?? [];
  return <section className="cs-fx__sec" aria-label="High-quality FX" data-ctl="fx.proeq">
    <h3 className="cs-fx__h"><Tape size="s">High-quality FX</Tape></h3>
    {eqs.map(n => {
      const state = fromParams(n.state.params);
      const curve = (domain: number) => Array.from({ length: 90 }, (_, i) => {
        const x = i / 89 * 240, f = 10 * (Math.min(22000, sr * .49) / 10) ** (i / 89);
        const db = n.bypass ? 0 : response(state, f, sr, domain);
        return `${i ? "L" : "M"}${x.toFixed(2)},${(32 - Math.max(-24, Math.min(24, db)) * 32 / 24).toFixed(2)}`;
      }).join(" ");
      return <div key={n.id} className="cs-fx__row">
        <InsertToggle owner={owner} node={n.id} ctl={`fx.proeq.${n.id}.on`} label="Pro EQ" />
        <svg viewBox="0 0 240 64" style={{ width: "100%", maxWidth: 240, height: 64 }} role="img" aria-label="Pro EQ Mid and Side response">
          <line x1="0" y1="32" x2="240" y2="32" stroke="currentColor" opacity=".2" />
          <path d={curve(1)} stroke="currentColor" fill="none" />
          <path d={curve(2)} stroke="currentColor" strokeDasharray="4 3" fill="none" />
        </svg>
        <Key ctl={`fx.proeq.${n.id}.open`} label="Open in FX" onClick={() => openHqFx(owner, n.id)} />
      </div>;
    })}
    <Key ctl="fx.proeq.add" label="Add Pro EQ" onClick={() => {
      const added = addHqFx(synthStore.getState().song, owner, "proeq");
      if (added && synthStore.getState().edit("Add Pro EQ", added.commands)) openHqFx(owner, added.node);
    }} />
  </section>;
}

/** The compact Pro Filter row: on/off, a small response curve, Open in FX. */
function ProFilterQuick({ channelId }: { channelId: string }) {
  const nodes = useSynth(s => s.song.channels.find(c => c.id === channelId)?.inserts.nodes);
  const sr = useAudio(s => s.sampleRate) ?? 48000;
  const owner = { kind: "channel", id: channelId } as const;
  const filters = nodes?.filter(n => n.module.id === "profilter") ?? [];
  return <section className="cs-fx__sec" aria-label="Pro Filter" data-ctl="fx.profilter">
    <h3 className="cs-fx__h"><Tape size="s">Pro Filter</Tape></h3>
    {filters.map(n => {
      const state = filterFromParams(n.state.params);
      const path = n.bypass ? "" : filterCurve(state, sr).map((p, i) => `${i ? "L" : "M"}${(p.x * 240).toFixed(2)},${(64 * (1 - (Math.max(-48, Math.min(24, p.db)) + 48) / 72)).toFixed(2)}`).join(" ");
      return <div key={n.id} className="cs-fx__row">
        <InsertToggle owner={owner} node={n.id} ctl={`fx.profilter.${n.id}.on`} label="Pro Filter" />
        <svg viewBox="0 0 240 64" style={{ width: "100%", maxWidth: 240, height: 64 }} role="img" aria-label={`Pro Filter ${CHARACTERS[state.character]} ${TYPES[state.type]} at ${Math.round(state.cutoff)} Hz`}>
          <line x1="0" y1={64 * (1 - 48 / 72)} x2="240" y2={64 * (1 - 48 / 72)} stroke="currentColor" opacity=".2" />
          {path && <path d={path} stroke="currentColor" fill="none" />}
        </svg>
        <Key ctl={`fx.profilter.${n.id}.open`} label="Open in FX" onClick={() => openHqFx(owner, n.id)} />
      </div>;
    })}
    <Key ctl="fx.profilter.add" label="Add Pro Filter" onClick={() => {
      const added = addHqFx(synthStore.getState().song, owner, "profilter");
      if (added && synthStore.getState().edit("Add Pro Filter", added.commands)) openHqFx(owner, added.node);
    }} />
  </section>;
}

/** `facts` lets a test (or anything that already has the descriptors) pass them in; the sheet otherwise reads the loaded ones. */
export function TrackFxContent({ channelId, facts }: { channelId: string; facts?: Record<string, ModuleFacts> }) {
  useEffect(() => void loadModuleFacts(FX_MODULES), []);
  return (
    <div className="cs-fx" data-ctl="fx">
      <AddLiteEffects ctl="fx.lite" />
      <EqSection channelId={channelId} given={facts?.eq3} />
      <SendsSection channelId={channelId} />
      <DuckSection channelId={channelId} />
      <CompSection channelId={channelId} given={facts?.comp} />
      <VowelSection channelId={channelId} facts={facts?.vowel} />
      <ProEqQuick channelId={channelId} />
      <ProFilterQuick channelId={channelId} />
      <p className="cs-fx__pc">
        <span className="cs-chip cs-chip--pc" data-ctl="fx.onpc">ON PC</span>
        <span>The full mixer with insert slots and groups is in the Full version.</span>
      </p>
    </div>
  );
}

export function TrackFxSheet({ channelId, open, onClose }: { channelId: string | undefined; open: boolean; onClose: () => void }) {
  const channel = useSynth((s) => s.song.channels.find((c) => c.id === channelId));
  useEffect(() => {
    if (!open) return;
    window.addEventListener("synth:open-hqfx", onClose);
    return () => window.removeEventListener("synth:open-hqfx", onClose);
  }, [open, onClose]);
  if (channelId === undefined || channel === undefined) return null;
  return (
    <Sheet open={open} onClose={onClose} label={`Track FX: ${channel.name}`} ctl="fx.sheet" tall title={<><Tape size="m">{channel.name}</Tape><span className="cs-entry__sub">Track FX · {instrumentLabel(channel)}</span></>}>
      <TrackFxContent channelId={channelId} />
    </Sheet>
  );
}
