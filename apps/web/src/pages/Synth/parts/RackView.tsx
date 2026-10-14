import { selectChannel, useSelection } from "../../../desk/selection.ts";
import { EDITOR_VERBS } from "../../../desk/editors/verbs.ts";
import { FreezeLine, useFreezeMessage } from "../freeze.tsx";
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
import { STRIP_FACTS } from "../bay.ts";
import { useRing } from "../bayui.ts";
import { Wire } from "./Wire.tsx";
import { Fader } from "../controls/Fader.tsx";
import { formatParam } from "../controls/logic.ts";
import { IconKnob } from "../controls/icons.tsx";
import { Key } from "../controls/Key.tsx";
import { Tape } from "../controls/Tape.tsx";
import { loadModuleFacts, useModules } from "../modules.ts";
import { VOLUME_DB, effectiveMute, headNode, instrumentLabel } from "../params.ts";
import { channelCap, deleteTrackCommands, renameTrackCommand } from "../tracks.ts";
import { ConfirmSheet } from "../controls/ConfirmSheet.tsx";
import { ContextSheet } from "../controls/ContextSheet.tsx";
import { isContextKey, useLongPress } from "../controls/longpress.ts";
import { TextEntry } from "../controls/TextEntry.tsx";
import { rowMenu } from "../contextmenus.ts";
import { synthStore, useSynth } from "../store.ts";
import { DrumKitPanel } from "./DrumKitPanel.tsx";
import { InstrumentPanel } from "./InstrumentPanel.tsx";
import { TrackFxSheet } from "./TrackFxSheet.tsx";
import { AddDrums } from "./DrumKitPanel.tsx";
import { Sheet } from "../controls/Sheet.tsx";
import { addTrackCommands } from "../addtrack.ts";
import { AddTrackList, AddTrackSheet } from "./AddTrackSheet.tsx";
import { ForgeSheet } from "./ForgeView.tsx";
import { PromptDesigner } from "./PromptDesigner.tsx";

/** The estimated CPU of the song: voices in use × each module's measured cost per voice (descriptor.json). */
export function BudgetLine({ desktop = false }: { desktop?: boolean } = {}) {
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
        {budget.total === undefined ? "" : desktop ? "of one core, " : "of one core · "}
        {desktop ? budgetDetail(budget).replaceAll(" · ", ", ") : budgetDetail(budget)}
      </span>
    </div>
  );
}

function ChannelRow({ channel, index, onOpen, onFx, onMenu, desktop = false }: { desktop?: boolean; channel: Channel; index: number; onOpen: () => void; onFx: () => void; onMenu: () => void }) {
  const selected = useSelection((s) => s.channel === channel.id);
  const cap = channelCap(channel, index);
  const press = useLongPress(onMenu);
  const silenced = useSynth((s) => effectiveMute(s.song, channel.id));
  const id = channel.id;
  const hasInstrument = headNode(channel) !== undefined;
  const volTarget = { kind: "strip", owner: id, param: "volDb" } as const;
  const volRing = useRing(volTarget, 1, channel.volDb);
  return (
    // The context-menu key (or Shift+F10) on anything in the row opens the row's menu, unless a control inside already took it (a fader's own menu).
    <div className={`cs-row${silenced ? " is-dim" : ""}${desktop && selected ? " is-selected" : ""}`} style={desktop && selected ? { outline: "2px solid var(--cs-cap-blue)", outlineOffset: -2 } : undefined} onClick={desktop ? () => selectChannel(id) : undefined} data-ctl={`channel.${id}`} onKeyDown={(e) => !e.defaultPrevented && isContextKey(e) && (e.preventDefault(), onMenu())}>
      <div className="cs-row__top">
        <div className="cs-row__id" data-ctl={`channel.${id}.id`} title="Hold for the track menu" {...press.handlers}>
          <i className={`cs-row__cap cs-cap-${cap}`} aria-hidden="true" />
          <span className="cs-row__num" aria-hidden="true">
            {index + 1}
          </span>
          <Tape size="m" tilt={index % 2 === 0 ? 1 : 2}>
            {channel.name}
          </Tape>
          <span className="cs-row__inst">{instrumentLabel(channel)}</span>
          <FreezeLine channel={id} />
        </div>
        <Key ctl={`channel.${id}.mute`} toggle tone="yellow" square on={channel.mute} label={desktop ? "Mute" : "M"} ariaLabel={`Mute ${channel.name}`} onClick={() => synthStore.getState().setChannelMute(id, !channel.mute)} />
        <Key ctl={`channel.${id}.solo`} toggle tone="white" square on={channel.solo} label={desktop ? "Solo" : "S"} ariaLabel={`Solo ${channel.name}`} onClick={() => synthStore.getState().setChannelSolo(id, !channel.solo)} />
      </div>
      <div className="cs-row__bottom">
        <Wire target={volTarget}>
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
          modulation={volRing === undefined ? undefined : { min: volRing.min, max: volRing.max }}
          menu={({ openEntry }) => faderMenu({ spec: VOLUME_DB, shown: channel.volDb, format: (v) => formatParam(v, VOLUME_DB), onChange: (v) => liveParam({ kind: "strip", channel: id, param: "gainDb" }, v), onCommit: (v) => synthStore.getState().setChannelVolume(id, v), openEntry, bay: { target: volTarget, param: STRIP_FACTS.volDb, label: `${channel.name} volume`, home: id } })}
        />
        </Wire>
        {silenced && !channel.mute && (
          <span className="cs-row__tag" data-ctl={`channel.${id}.silent`}>
            silent (solo)
          </span>
        )}
        {desktop && <Key ctl={`channel.${id}.notes`} label="Notes" ariaLabel={`Edit notes for ${channel.name}`} onClick={() => EDITOR_VERBS["channel.notes"]!({ kind: "rackrow", channel: id })} />}
        <Key ctl={`channel.${id}.fx`} className="cs-row__open" label={desktop ? "Fx" : "FX"} ariaLabel={`Open the track effects of ${channel.name}`} onClick={onFx} />
        <Key ctl={`channel.${id}.open`} className="cs-row__sound" icon={<IconKnob />} label="Sound" ariaLabel={`Open the ${instrumentLabel(channel)} panel of ${channel.name}`} disabled={!hasInstrument} title={hasInstrument ? undefined : "This channel has no instrument"} onClick={onOpen} />
      </div>
    </div>
  );
}

function RowWrap({ extra, children, onDrop, onDragOver }: { extra?: React.ReactNode; children: React.ReactNode; onDrop?: React.DragEventHandler<HTMLDivElement>; onDragOver?: React.DragEventHandler<HTMLDivElement> }) {
  return extra === undefined && onDrop === undefined ? <>{children}</> : <div className="desk-rack-row" onDrop={onDrop} onDragOver={onDragOver}>{children}{extra}</div>;
}

export type RackViewProps = {
  onOpenInstrument?: (channel: string) => void;
  onOpenFx?: (channel: string) => void;
  onForge?: () => void;
  onDesigner?: () => void;
  rowExtra?: (channel: Channel) => React.ReactNode;
  onRowDrop?: (channel: Channel, event: React.DragEvent<HTMLDivElement>) => void;
  onRowDragOver?: React.DragEventHandler<HTMLDivElement>;
};

export function RackView({ onOpenInstrument, onOpenFx, onForge, onDesigner, rowExtra, onRowDrop, onRowDragOver }: RackViewProps = {}) {
  const channels = useSynth((s) => s.song.channels);
  const facts = useModules((s) => s.facts);
  const [open, setOpen] = useState<string | undefined>(undefined);
  const [fxFor, setFxFor] = useState<string | undefined>(undefined);
  const [menuFor, setMenuFor] = useState<string | undefined>(undefined);
  const [sampleAdd, setSampleAdd] = useState(false);
  const freezeMessage = useFreezeMessage(menuFor);
  const [renaming, setRenaming] = useState<string | undefined>(undefined);
  const [deleting, setDeleting] = useState<string | undefined>(undefined);
  const [designing, setDesigning] = useState(false);
  const [forging, setForging] = useState(false);
  const [adding, setAdding] = useState(false);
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
          Tracks {onOpenInstrument ? "" : "·"} {channels.length}
        </h2>
      </div>
      <AddDrums ctl="rack.drums" />
      <div className="cs-conn__mode">
        <Key ctl="rack.add" label="+ Track" ariaLabel="Add a track" title="Add a track with an instrument" onClick={() => setAdding(true)} />
        <Key ctl="rack.lyria" label="+ Lyria" ariaLabel="Design a sound with Lyria" title="A guided prompt designer. Nothing is spent until you press Generate." onClick={() => onDesigner ? onDesigner() : setDesigning(true)} />
        <Key ctl="rack.forge" label="Forge" ariaLabel="Open the Forge: grab a chunk of a take and play it" title="Grab a 1/16 chunk of a sound and play it from a Sample Synth track" onClick={() => onForge ? onForge() : setForging(true)} />
      </div>
      <BudgetLine desktop={onOpenInstrument !== undefined} />
      {channels.map((c, i) => (
        <RowWrap key={c.id} extra={rowExtra?.(c)} onDragOver={onRowDragOver} onDrop={onRowDrop ? (event) => onRowDrop(c, event) : undefined}>
          <ChannelRow desktop={onOpenInstrument !== undefined} channel={c} index={i} onOpen={() => onOpenInstrument ? onOpenInstrument(c.id) : setOpen(c.id)} onFx={() => onOpenFx ? onOpenFx(c.id) : setFxFor(c.id)} onMenu={() => setMenuFor(c.id)} />
        </RowWrap>
      ))}
      {adding && (onOpenInstrument ? <Sheet open onClose={() => setAdding(false)} label="Add a track" ctl="addtrack.sheet" title="Add track">
        <AddTrackList names={Object.fromEntries(Object.entries(facts).map(([id, fact]) => [id, fact?.name]))} onPick={(module) => {
          if (module.id === "samplesynth") { setAdding(false); setSampleAdd(true); return; }
          const commands = addTrackCommands(synthStore.getState().song, module.id);
          if (commands && synthStore.getState().edit(`Add ${module.label} track`, commands)) setAdding(false);
        }} />
      </Sheet> : <AddTrackSheet open onClose={() => setAdding(false)} />)}
      {sampleAdd && <AddTrackSheet desktop open initialModule="samplesynth" onClose={() => setSampleAdd(false)} />}
      {forging && <ForgeSheet open onClose={() => setForging(false)} />}
      {designing && <PromptDesigner open onClose={() => setDesigning(false)} />}
      <TrackFxSheet channelId={fxFor} open={fxFor !== undefined} onClose={() => setFxFor(undefined)} />
      <ContextSheet
        open={menuFor !== undefined}
        onClose={() => setMenuFor(undefined)}
        ctl="row.menu"
        title={channels.find((c) => c.id === menuFor)?.name ?? "Track"}
        subtitle={freezeMessage ?? "Track"}
        items={menuFor === undefined ? [] : rowMenu({ channelId: menuFor, onRename: () => setRenaming(menuFor), onDelete: () => setDeleting(menuFor) })}
      />
      <TextEntry
        open={renaming !== undefined}
        ctl="row.rename"
        title="Rename track"
        value={channels.find((c) => c.id === renaming)?.name ?? ""}
        onSet={(name) => {
          const cmd = renaming === undefined ? undefined : renameTrackCommand(synthStore.getState().song, renaming, name);
          if (cmd !== undefined) synthStore.getState().edit(`Rename ${channels.find((c) => c.id === renaming)?.name ?? ""}`, [cmd]);
          setRenaming(undefined);
        }}
        onClose={() => setRenaming(undefined)}
      />
      <ConfirmSheet
        open={deleting !== undefined}
        ctl="row.delete"
        title="Delete track"
        message={`${channels.find((c) => c.id === deleting)?.name ?? "This track"} and its notes will be removed from the song. Undo brings it all back.`}
        action={`Delete ${channels.find((c) => c.id === deleting)?.name ?? "track"}`}
        onConfirm={() => {
          const cmds = deleting === undefined ? undefined : deleteTrackCommands(synthStore.getState().song, deleting);
          if (cmds !== undefined) synthStore.getState().edit(`Delete ${channels.find((c) => c.id === deleting)?.name ?? ""}`, cmds);
          setDeleting(undefined);
        }}
        onClose={() => setDeleting(undefined)}
      />
    </section>
  );
}
