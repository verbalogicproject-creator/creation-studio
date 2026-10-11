// An instrument panel: one full-height page for one channel's instrument, built from the module's
// parameter list (layouts.ts) as plates of controls, with the amp envelope as a drawn editor. Only
// the panel body scrolls; the transport and the navigation stay where they are.
//
// The header carries the way back to the Rack, the channel name, the module's measured cost, and the
// preset A/B keys: two complete parameter sets held in this page's memory (nothing is saved), where
// switching is one undoable edit.
import { useEffect, useMemo, useState } from "react";
import { useArm } from "./LiveLamp.tsx";
import { initialAb, currentParams, resolveActive, runCopyAToB, runSwitch, slotsFor, useAb } from "../ab.ts";
import { formatPercent } from "../budget.ts";
import { IconBack } from "../controls/icons.tsx";
import { Key } from "../controls/Key.tsx";
import { Tape } from "../controls/Tape.tsx";
import { splitPadParam } from "../drumkit.ts";
import { buildPanel, type ControlModel, type PlateModel } from "../layouts.ts";
import { loadModuleFacts, useModules, type ModuleFacts } from "../modules.ts";
import { capOf, headNode, instrumentLabel } from "../params.ts";
import { channelCap } from "../tracks.ts";
import { useSynth } from "../store.ts";
import { EnvelopeEditor, useInstrumentParams } from "./EnvelopeEditor.tsx";
import { FmFlow } from "./FmFlow.tsx";
import { MacroRow } from "./MacroRow.tsx";
import { SampleBlock } from "./SampleBlock.tsx";
import { SoundChip } from "./SoundSheet.tsx";
import { ParamControl } from "./ParamControl.tsx";

/** One envelope editor with a tab key per envelope; only the chosen envelope is drawn (its handles and keys are the ordinary editor's). */
function TabbedEnvelope({ channelId, plate }: { channelId: string; plate: PlateModel }) {
  const tabs = plate.tabs ?? [];
  const [at, setAt] = useState(0);
  const tab = tabs[Math.min(at, tabs.length - 1)];
  if (tab === undefined) return null;
  return (
    <div className="cs-envtabs" data-ctl={`panel.${channelId}.plate.${plate.id}.tabs`}>
      <div className="cs-seg" role="tablist" aria-label={plate.title}>
        {tabs.map((t, i) => (
          <Key key={t.label} ctl={`panel.${channelId}.plate.${plate.id}.tab.${t.label.toLowerCase()}`} toggle on={i === at} label={t.label} ariaLabel={`${t.label} envelope`} onClick={() => setAt(i)} />
        ))}
      </div>
      <EnvelopeEditor key={tab.label} channelId={channelId} model={tab.envelope} />
    </div>
  );
}

function Plate({ channelId, plate, cap }: { channelId: string; plate: PlateModel; cap: ReturnType<typeof capOf> }) {
  const params = useInstrumentParams(channelId);
  // A linked plate (the bass's filter envelope) collapses to one line while its switch is on: the parameters it hides follow something else.
  const link = plate.link;
  const linkControl = link === undefined ? undefined : plate.controls.find((c) => c.param === link.param);
  const linked = link !== undefined && linkControl !== undefined && (params[link.param] ?? linkControl.native.default) >= 0.5;
  const controls = linked ? plate.controls.filter((c) => !link!.hides.includes(c.param)) : plate.controls;
  const count = plate.envelope === undefined && plate.tabs === undefined && plate.diagram === undefined ? controls.length : 0;
  return (
    <section className={`cs-plate cs-pl${plate.envelope !== undefined || plate.tabs !== undefined || plate.diagram !== undefined || count >= 4 ? " cs-pl--wide" : ""}`} style={{ ["--n" as string]: count }} data-ctl={`panel.${channelId}.plate.${plate.id}`} aria-label={plate.title}>
      <header className="cs-pl__head">
        <Tape size="s">{plate.title}</Tape>
        {plate.hint !== undefined && (
          <span className="cs-pl__hint" data-ctl={`panel.${channelId}.plate.${plate.id}.hint`}>
            {plate.hint}
          </span>
        )}
      </header>
      {plate.envelope !== undefined ? (
        <EnvelopeEditor channelId={channelId} model={plate.envelope} />
      ) : plate.tabs !== undefined ? (
        <TabbedEnvelope channelId={channelId} plate={plate} />
      ) : plate.diagram === "fm" ? (
        <FmFlow channelId={channelId} controls={plate.controls} cap={cap} />
      ) : (
        <div className="cs-pl__row">
          {controls.map((c) => (
            <ParamControl key={c.param} channelId={channelId} model={c} cap={cap} />
          ))}
        </div>
      )}
      {linked && (
        <p className="cs-fx__none" data-ctl={`panel.${channelId}.plate.${plate.id}.linked`}>
          {link!.text}
        </p>
      )}
    </section>
  );
}

/** The Quick plate: the knobs that matter most. Each is the same target as its home knob on the plates below (both are live). */
export function QuickPlate({ channelId, controls, cap, ctlPrefix }: { channelId: string; controls: ControlModel[]; cap: ReturnType<typeof capOf>; ctlPrefix: string }) {
  if (controls.length === 0) return null;
  return (
    <section className="cs-plate cs-pl cs-pl--wide cs-quick" data-ctl={`${ctlPrefix}.plate`} aria-label="Quick">
      <header className="cs-pl__head">
        <Tape size="s">Quick</Tape>
      </header>
      <div className="cs-pl__row">
        {controls.map((c) => (
          <ParamControl key={c.param} channelId={channelId} model={c} cap={cap} ctl={`${ctlPrefix}.${splitPadParam(c.param)?.[1] ?? c.param}`} />
        ))}
      </div>
    </section>
  );
}

/** Preset A/B: which slot the sound is on, switch, and copy A to B. */
function AbKeys({ channelId, facts }: { channelId: string; facts: ModuleFacts }) {
  const song = useSynth((s) => s.song);
  const slots = useAb((s) => s.slots[channelId]);
  const current = useMemo(() => currentParams(song, channelId, facts), [song, channelId, facts]);
  // The slots start as the sound the panel was opened on.
  useEffect(() => {
    slotsFor(channelId, current);
    // Only when the panel opens (or the module's parameters arrive): later changes are the user's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channelId, facts]);
  const state = slots ?? initialAb(current);
  const { active, edited } = resolveActive(state, current);
  const pick = (slot: "a" | "b") => {
    if (slot !== active) runSwitch(channelId, facts);
  };
  return (
    <div className="cs-ab" role="group" aria-label="Preset A/B">
      <div className="cs-seg">
        <Key ctl="panel.ab.a" toggle on={active === "a"} label="A" ariaLabel="Preset A" onClick={() => pick("a")} />
        <Key ctl="panel.ab.b" toggle on={active === "b"} label="B" ariaLabel="Preset B" onClick={() => pick("b")} />
      </div>
      <Key ctl="panel.ab.copy" variant="ghost" label="A → B" ariaLabel="Copy A to B" title="Copy sound A to B" onClick={() => runCopyAToB(channelId, facts)} />
      <span className="cs-ab__note" data-ctl="panel.ab.note" role="status">
        {edited ? `Edited since ${active.toUpperCase()}` : "kept in this page only"}
      </span>
    </div>
  );
}

export function InstrumentPanel({ channelId, index, onBack }: { channelId: string; index: number; onBack: () => void }) {
  const channel = useSynth((s) => s.song.channels.find((c) => c.id === channelId));
  const moduleId = channel === undefined ? undefined : headNode(channel)?.module.id;
  const facts = useModules((s) => (moduleId === undefined ? undefined : s.facts[moduleId]));
  const failed = useModules((s) => (moduleId === undefined ? undefined : s.failed[moduleId]));
  useArm(channel === undefined ? undefined : channelId); // an instrument panel plays its track by hand while it is open
  useEffect(() => {
    if (moduleId !== undefined) void loadModuleFacts([moduleId]);
  }, [moduleId]);
  return <InstrumentPanelView channelId={channelId} index={index} onBack={onBack} facts={facts} failed={failed} />;
}

/** The panel for facts already in hand (or not yet: facts undefined shows the loading or failure line). */
export function InstrumentPanelView({ channelId, index, onBack, facts, failed }: { channelId: string; index: number; onBack: () => void; facts: ModuleFacts | undefined; failed: string | undefined }) {
  const channel = useSynth((s) => s.song.channels.find((c) => c.id === channelId));
  const moduleId = channel === undefined ? undefined : headNode(channel)?.module.id;
  const panel = useMemo(() => (facts === undefined ? undefined : buildPanel(facts)), [facts]);
  const cap = channel === undefined ? capOf(index) : channelCap(channel, index);

  if (channel === undefined) {
    return (
      <section className="cs-panel" data-ctl="view.panel" aria-label="Instrument panel">
        <div className="cs-panel__bar">
          <Key ctl="panel.back" variant="ghost" icon={<IconBack />} label="Rack" ariaLabel="Back to the Rack" onClick={onBack} />
        </div>
        <p className="cs-panel__msg">That channel is no longer in the song.</p>
      </section>
    );
  }

  return (
    <section className="cs-panel" data-ctl="view.panel" aria-label={`${channel.name} instrument panel`} data-module={moduleId}>
      <div className="cs-panel__bar">
        <Key ctl="panel.back" variant="ghost" icon={<IconBack />} label="Rack" ariaLabel="Back to the Rack" onClick={onBack} />
        <i className={`cs-row__cap cs-cap-${cap}`} aria-hidden="true" />
        <Tape size="m" ctl="panel.channel">
          {channel.name}
        </Tape>
        <span className="cs-panel__ch">ch {index + 1}</span>
      </div>
      <div className="cs-panel__head">
        <div className="cs-panel__id">
          <h2 className="cs-panel__name" data-ctl="panel.title">
            {instrumentLabel(channel)}
          </h2>
          <span className="cs-panel__cost" data-ctl="panel.cpu">
            {facts === undefined ? "—" : `${facts.voices ?? "—"} voices · ${formatPercent(facts.cpuPerVoice)} of a core per voice`}
          </span>
        </div>
        {moduleId !== undefined && <SoundChip channelId={channelId} moduleId={moduleId} />}
        {facts !== undefined && <AbKeys channelId={channelId} facts={facts} />}
      </div>
      <div className="cs-panel__body" data-ctl="panel.body">
        {panel === undefined ? (
          <p className="cs-panel__msg" role={failed === undefined ? "status" : "alert"} data-ctl="panel.status">
            {failed === undefined ? "Reading the module's parameters…" : `The parameter list of ${moduleId ?? "this module"} could not be read (${failed}). Check that the studio server is running, then open the panel again.`}
          </p>
        ) : (
          <div className="cs-panel__plates">
            <QuickPlate channelId={channelId} controls={panel.quick} cap={cap} ctlPrefix={`panel.${channelId}.quick`} />
            <MacroRow channelId={channelId} />
            {moduleId === "samplesynth" && <SampleBlock channelId={channelId} />}
            {panel.plates.map((p) => (
              <Plate key={p.id} channelId={channelId} plate={p} cap={cap} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
