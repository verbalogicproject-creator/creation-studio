import { useControllerPreview } from "../../pages/Synth/midilearn.ts";
import { touchTarget } from "../../pages/Synth/lasttouched.ts";
import { FreezeLine, freezeMenu, useFreezeMessage } from "../../pages/Synth/freeze.tsx";
import { ContextList } from "../../pages/Synth/controls/ContextSheet.tsx";
import { ownerKey } from "@creation-studio/synth";
import { sagIds } from "../sag/ids.ts";
import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import type { NodeAddress, Song } from "@creation-studio/synth";
import { registerBody, type WindowBodyProps } from "../bodies.ts";
import { isDeskDrag, readDrag } from "../drag.ts";
import { DRAG_MIME } from "../registry.ts";
import { openPlugin } from "../workspace.ts";
import { selectOnBus, useSelectedChannel } from "../followSelection.ts";
import { synthStore, useSynth } from "../../pages/Synth/store.ts";
import { liveParam, setTouched, useAudio } from "../../pages/Synth/audio.ts";
import { Fader } from "../../pages/Synth/controls/Fader.tsx";
import { Knob } from "../../pages/Synth/controls/Knob.tsx";
import { VOLUME_DB } from "../../pages/Synth/params.ts";
import { dbTaper, FADER_POINTS, type ParamSpec } from "../../pages/Synth/controls/logic.ts";
import { stripAnchor, sourceAnchor } from "../cables/anchors.ts";
import { dbText, type MeterReading } from "../../pages/Synth/meters.ts";
import type { Owner } from "../../pages/Synth/fx.ts";
import { ReductionPlace } from "../../pages/Synth/parts/FxControls.tsx";
import { isKeyedComp } from "../../pages/Synth/fx.ts";
import { useMixerMeters } from "../mixer/meters.ts";
import { mixerStrips, insertList, outputChoices, sendChoices, keyChoices, planAction, planDrop, stripTarget, sendTarget, mixLiveWrites, liveSendValue, removeBusNotice, type MixerAction, type Strip, type CommandPlan } from "../mixer/model.ts";
import { FitLamp } from "../../pages/Synth/parts/FitLamp.tsx";
import "../mixer/mixer.css";

const PAN: ParamSpec = { min: -1, max: 1, default: 0, step: 0.01, fineStep: 0.001, pageStep: 0.1 };
const SEND: ParamSpec = { ...VOLUME_DB, max: 12, default: -12 };
const SEND_TAPER = dbTaper([...FADER_POINTS.slice(0, -1), [1, 12]]);
type Menu = { type: "channel"; id: string } | { type: "insert" | "branch"; owner: Owner; edge?: string } | { type: "output"; owner: Owner } | { type: "key"; address: NodeAddress } | { type: "bus"; kind: "return" | "group" } | { type: "delete-bus"; id: string } | { type: "delete-pad"; id: string };
type Run = (action: MixerAction, label: string) => boolean;
type Drop = (event: DragEvent, owner: Owner, edge?: string) => void;

const dragOver = (e: DragEvent) => { if (isDeskDrag(e.dataTransfer)) { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = e.ctrlKey || e.altKey ? "copy" : "move"; } };

export function MixerWindow({ window: win }: WindowBodyProps) {
  const song = useSynth((s) => s.song);
  return <MixerContent song={song} visible={!win.minimised} />;
}

/** The session-connected window above and server-rendered checks share this view. */
export function MixerContent({ song, visible = true }: { song: Song; visible?: boolean }) {
  const strips = useMemo(() => mixerStrips(song), [song]);
  // The selected channel (the selection bus, rule R3) is the selected strip; a bus or the master is picked locally.
  const channel = useSelectedChannel();
  const [picked, setPicked] = useState<string>();
  useEffect(() => { setPicked(undefined); }, [channel]);
  const selected = strips.find((s) => s.key === (picked ?? (channel === undefined ? undefined : `channel:${channel}`))) ?? strips[0]!;
  const pickStrip = (strip: Strip) => { if (strip.kind === "channel") { selectOnBus({ channel: strip.id }); setPicked(undefined); } else setPicked(strip.key); };
  const [matrix, setMatrix] = useState(false);
  const [menu, setMenu] = useState<Menu>();
  const [problem, setProblem] = useState<string>();
  const frame = useRef<HTMLElement>(null);
  const readings = useMixerMeters(strips, visible && !matrix, frame);
  const guardReduction = useAudio((s) => s.guardReduction);
  const execute = (plan: CommandPlan, label: string) => {
    if (plan.problem) { setProblem(plan.problem); return false; }
    if (!plan.commands.length) { setProblem(undefined); return true; }
    const state = synthStore.getState();
    const ok = state.edit(label, plan.commands);
    setProblem(ok ? undefined : synthStore.getState().error ?? "The edit was refused.");
    return ok;
  };
  const run: Run = (action, label) => execute(planAction(synthStore.getState().song, action), label);
  const drop: Drop = (e, owner, edge) => {
    e.preventDefault(); e.stopPropagation();
    execute(planDrop(synthStore.getState().song, owner, edge, readDrag(e.dataTransfer), e.ctrlKey || e.altKey), e.ctrlKey || e.altKey ? "Copy insert" : "Drop insert");
  };
  const show = (next: Menu) => { setProblem(undefined); setMenu(next); };
  return <section ref={frame} className="desk-mixer" aria-label="Mixer" data-ctl="desk.mixer" onKeyDown={(e) => { if (e.key === "Escape" && menu) { e.stopPropagation(); setMenu(undefined); } }}>
    <header className="desk-mixer-toolbar">
      <div role="group" aria-label="Mixer view"><button type="button" aria-pressed={!matrix} onClick={() => setMatrix(false)}>Strips</button><button type="button" aria-pressed={matrix} onClick={() => setMatrix(true)}>Send matrix</button></div>
      <span className="desk-mixer-count">{song.channels.length} channels, {song.buses.length} buses</span>
      <button type="button" onClick={() => show({ type: "bus", kind: "return" })}>New return</button><button type="button" onClick={() => show({ type: "bus", kind: "group" })}>New group</button>
    </header>
    {matrix ? <SendMatrix song={song} strips={strips} run={run} /> : <div className="desk-mixer-strips" aria-label="Mixer strips">
      {strips.map((strip) => <MixerStrip key={strip.key} song={song} strip={strip} selected={selected.key === strip.key} reading={readings[strip.key]} guardReduction={guardReduction} run={run} show={show} drop={drop} pick={() => pickStrip(strip)} />)}
    </div>}
    <MixerDetails song={song} strip={selected} run={run} show={show} drop={drop} />
    <div className={`desk-mixer-status${problem ? " is-problem" : ""}`} role={problem ? "alert" : "status"}>{problem ?? "Drag slots onto a wire to move. Hold Ctrl or Alt to copy. Click a slot to open its plugin."}</div>
    {menu && <MixerMenu key={JSON.stringify(menu)} song={song} menu={menu} run={run} close={() => setMenu(undefined)} />}
  </section>;
}

function MixerStrip({ song, strip, selected, reading, guardReduction, run, show, drop, pick }: { song: Song; strip: Strip; selected: boolean; reading: MeterReading; guardReduction: number; run: Run; show: (m: Menu) => void; drop: Drop; pick: () => void }) {
  const volumePreview = useControllerPreview({ kind: "strip", owner: strip.id, param: "volDb" });
  const panPreview = useControllerPreview({ kind: "strip", owner: strip.id, param: "pan" });
  const silenced = strip.mute || (strip.kind === "channel" && song.channels.some((c) => c.solo) && !strip.solo);
  return <article className={`desk-mixer-strip${selected ? " is-selected" : ""}${strip.kind === "master" ? " is-master" : ""}`} aria-label={`${strip.name} strip`} data-strip={strip.key} data-colour={strip.colour} onPointerDown={pick} onFocusCapture={pick} onContextMenu={(e) => { if (strip.kind === "channel") { e.preventDefault(); show({ type: "channel", id: strip.id }); } }}>
    <button type="button" className="desk-mixer-name" aria-pressed={selected} onClick={pick}>{strip.name}</button>
    {strip.kind === "channel" && <><button type="button" aria-label={`${strip.name} track menu`} onClick={() => show({ type: "channel", id: strip.id })}>Track menu</button><FreezeLine channel={strip.id} /></>}
    <span className="desk-mixer-kind">{strip.source ? `Pad ${strip.source.pad}` : strip.kind === "channel" ? "Channel" : strip.kind === "master" ? "Main output" : `${strip.kind === "return" ? "Return" : "Group"} bus`}</span>
    {strip.kind === "master" && <GuardLight reduction={guardReduction ?? 0} />}
    {strip.kind === "channel" && !strip.source && <FitLamp channelId={strip.id} ctl={`desk.mixer.${strip.key}.fit`} />}
    <div className={`desk-mixer-level${silenced ? " is-muted" : ""}`}>
      <div data-port={stripAnchor(strip.owner, "volDb")}><Fader sagId={sagIds.strip(ownerKey(strip.owner), "volDb")} journeyTarget={{ kind: "strip", owner: strip.id, param: "volDb" }} ctl={`desk.mixer.${strip.key}.volume`} label={`${strip.name} volume`} cap={strip.colour} height={124} value={volumePreview ?? strip.volDb} spec={VOLUME_DB} onTouch={(on) => { if (on) touchTarget({ kind: "strip", owner: strip.id, param: "volDb" }, `${strip.name} volume`); setTouched(on); }} onChange={(v) => { for (const write of mixLiveWrites(synthStore.getState().song, strip.owner, "gainDb", v)) liveParam(write.target, write.value); }} onCommit={(v) => run({ type: "mix", owner: strip.owner, patch: { volDb: v } }, `${strip.name} volume`)} /></div>
      <div className="desk-mixer-level-side">
        <div data-port={sourceAnchor({ kind: "meter", channel: strip.id, ref: "level" })}><PeakMeter name={strip.name} reading={reading} /></div>
        <div data-port={stripAnchor(strip.owner, "pan")}><Knob sagId={sagIds.strip(ownerKey(strip.owner), "pan")} journeyTarget={{ kind: "strip", owner: strip.id, param: "pan" }} ctl={`desk.mixer.${strip.key}.pan`} label={`${strip.name} pan`} size="sm" value={panPreview ?? strip.pan} spec={PAN} onTouch={(on) => { if (on) touchTarget({ kind: "strip", owner: strip.id, param: "pan" }, `${strip.name} pan`); setTouched(on); }} onChange={(v) => liveParam(stripTarget(strip.owner, "pan"), v)} onCommit={(v) => run({ type: "mix", owner: strip.owner, patch: { pan: v } }, `${strip.name} pan`)} /></div>
        <div className="desk-mixer-latches"><button type="button" data-sag-id={sagIds.strip(ownerKey(strip.owner), "mute")} aria-label={`Mute ${strip.name}`} aria-pressed={strip.mute} onClick={() => run({ type: "mix", owner: strip.owner, patch: { mute: !strip.mute } }, `${strip.name} mute`)}>Mute</button>
          {strip.kind === "channel" && <button type="button" data-sag-id={sagIds.strip(ownerKey(strip.owner), "solo")} aria-label={`Solo ${strip.name}`} aria-pressed={!!strip.solo} onClick={() => run({ type: "mix", owner: strip.owner, patch: { solo: !strip.solo } }, `${strip.name} solo`)}>Solo</button>}</div>
      </div>
    </div>
    {strip.kind !== "master" && <button type="button" className="desk-mixer-output" aria-label={`${strip.name} output`} onClick={() => show({ type: "output", owner: strip.owner })}>Out: {song.buses.find((b) => b.id === strip.output)?.name ?? "Master"}</button>}
    <div className="desk-mixer-inserts" aria-label={`${strip.name} inserts`}>
      {strip.slots.map((slot, i) => {
        const wire = strip.wires.find((w) => w.before === slot.node.id);
        const previous = strip.slots[i - 1], next = strip.slots[i + 1];
        const earlier = previous && strip.wires.find((w) => w.before === previous.node.id);
        const patch = strip.kind === "master" ? song.master.inserts : strip.kind === "channel" ? song.channels.find((c) => c.id === strip.id)!.inserts : song.buses.find((b) => b.id === strip.id)!.inserts;
        const later = next && patch.edges.find((e) => e.kind === "audio" && e.from.node === next.node.id);
        return <div className="desk-mixer-slot" key={slot.node.id} data-node={slot.node.id} onDragOver={dragOver} onDrop={(e) => drop(e, strip.owner, wire?.id)}>
          <div className="desk-mixer-slot-row"><button type="button" className="desk-mixer-plugin" draggable onDragStart={(e) => { e.dataTransfer.setData(DRAG_MIME, JSON.stringify({ kind: "node", address: slot.address })); e.dataTransfer.effectAllowed = "copyMove"; }} onClick={() => openPlugin(slot.address)} title={`Open ${slot.name}. Drag to reorder.`}>{slot.name}</button>
            <button type="button" aria-label={`Bypass ${strip.name} ${slot.name}`} aria-pressed={slot.node.bypass} onClick={() => run({ type: "bypass", address: slot.address, on: !slot.node.bypass }, `${slot.name} bypass`)}>Byp</button>
            <button type="button" aria-label={`Remove ${strip.name} ${slot.name}`} onClick={() => run({ type: "remove-insert", address: slot.address }, `Remove ${slot.name}`)}>×</button></div>
          {isKeyedComp(slot.node) && <ReductionPlace ctl={`desk.mixer.${strip.key}.${slot.node.id}.reduction`} label="Reduction" owner={strip.owner} node={slot.node.id} />}
          <div className="desk-mixer-slot-tools"><button type="button" disabled={!earlier} aria-label={`Move ${slot.name} earlier`} onClick={() => earlier && run({ type: "move", address: slot.address, edge: earlier.id }, `Move ${slot.name} earlier`)}>Earlier</button><button type="button" disabled={!later} aria-label={`Move ${slot.name} later`} onClick={() => later && run({ type: "move", address: slot.address, edge: later.id }, `Move ${slot.name} later`)}>Later</button>
            {slot.hasKey && <button type="button" aria-label={`${strip.name} ${slot.name} key source`} onClick={() => show({ type: "key", address: slot.address })}>{slot.node.key ? "Key set" : "Key"}</button>}</div>
        </div>;
      })}
      <button type="button" className="desk-mixer-empty" aria-label={`Add insert to ${strip.name}`} onDragOver={dragOver} onDrop={(e) => drop(e, strip.owner)} onClick={() => show({ type: "insert", owner: strip.owner })}>+ Insert</button>
    </div>
    {strip.kind !== "master" && <div className="desk-mixer-sends" aria-label={`${strip.name} sends`}>{sendChoices(song, strip.owner).map((choice) => <SendCell key={choice.id} strip={strip} bus={choice.id} name={choice.name} reason={choice.reason} run={run} compact />)}{song.buses.length === 0 && <span>No buses yet</span>}</div>}
  </article>;
}

function GuardLight({ reduction }: { reduction: number }) {
  const active = reduction > 0.00001;
  return <span className={`desk-mixer-guard${active ? " is-reducing" : ""}`} role="status" aria-label={active ? "Output true-peak guard reducing" : "Output true-peak guard ready"} title={active ? "Output true-peak guard is reducing" : "Output true-peak guard ready"}><i aria-hidden="true" />Guard</span>;
}

function PeakMeter({ name, reading }: { name: string; reading: MeterReading }) {
  return <div className="desk-mixer-meter" role="meter" aria-label={`${name} peak`} aria-valuemin={-120} aria-valuemax={12} aria-valuenow={reading?.db} aria-valuetext={reading ? `${dbText(reading.db)}${reading.kind === "level" && reading.clip ? ", clipping" : ""}` : "No reading"}>
    <div className={`desk-mixer-meter-bar${reading?.kind === "level" && reading.clip ? " is-clipping" : ""}`}><i style={{ height: `${(reading?.fill ?? 0) * 100}%` }} /></div><span>{dbText(reading?.db)}</span>
  </div>;
}

function SendCell({ strip, bus, name, reason, run, compact = false }: { strip: Strip; bus: string; name: string; reason?: string; run: Run; compact?: boolean }) {
  const preview = useControllerPreview({ kind: "strip", owner: strip.id, param: "sendLevel", bus });
  const send = strip.sends.find((s) => s.bus === bus);
  return <div className={`desk-mixer-send${compact ? " is-compact" : ""}`} title={reason} data-hint={reason}>
    <button type="button" disabled={!!reason} aria-label={`${strip.name} send to ${name}`} aria-pressed={send?.on ?? false} onClick={() => run({ type: "send", owner: strip.owner, bus, change: { on: !send?.on } }, `${strip.name} send to ${name}`)}>{compact ? name : send ? send.on ? "On" : "Off" : "+ Send"}</button>
    {send && <><div data-port={stripAnchor(strip.owner, "sendLevel", bus)}><Fader sagId={sagIds.strip(ownerKey(strip.owner), `sendLevel/${bus}`)} journeyTarget={{ kind: "strip", owner: strip.id, param: "sendLevel", bus }} ctl={`desk.mixer.${strip.key}.send.${bus}`} label={`${strip.name} send to ${name} level`} orientation="horizontal" scale={false} cap={strip.colour} spec={SEND} taper={SEND_TAPER} value={preview ?? send.levelDb} disabled={!!reason} onTouch={(on) => { if (on) touchTarget({ kind: "strip", owner: strip.id, param: "sendLevel", bus }, `${strip.name} send to ${name}`); setTouched(on); }} onChange={(v) => { const value = liveSendValue(strip, bus, v); if (value !== undefined) liveParam(sendTarget(strip.owner, bus), value); }} onCommit={(v) => run({ type: "send", owner: strip.owner, bus, change: { levelDb: v } }, `${strip.name} send level`)} /></div>
      <button type="button" disabled={!!reason} aria-label={`${strip.name} send to ${name} ${send.pre ? "pre" : "post"} fader`} onClick={() => run({ type: "send", owner: strip.owner, bus, change: { pre: !send.pre } }, `${strip.name} send tap`)}>{send.pre ? "Pre" : "Post"}</button>
      <button type="button" aria-label={`Remove ${strip.name} send to ${name}`} onClick={() => run({ type: "remove-send", owner: strip.owner, bus }, "Remove send")}>×</button></>}
    {reason && !compact && <span className="desk-mixer-reason">{reason}</span>}
  </div>;
}

function SendMatrix({ song, strips, run }: { song: Song; strips: Strip[]; run: Run }) {
  return <div className="desk-mixer-matrix"><table><caption>Channel and bus sends</caption><thead><tr><th scope="col">From / to</th>{song.buses.map((b) => <th scope="col" key={b.id}>{b.name}</th>)}</tr></thead><tbody>{strips.filter((s) => s.kind !== "master").map((strip) => {
    const choices = sendChoices(song, strip.owner);
    return <tr key={strip.key}><th scope="row">{strip.name}</th>{choices.map((b) => <td key={b.id}><SendCell strip={strip} bus={b.id} name={b.name} reason={b.reason} run={run} /></td>)}</tr>;
  })}</tbody></table>{song.buses.length === 0 && <p>Create a return or group to add sends.</p>}</div>;
}

function MixerDetails({ song, strip, run, show, drop }: { song: Song; strip: Strip; run: Run; show: (m: Menu) => void; drop: Drop }) {
  return <section className="desk-mixer-details" aria-label={`${strip.name} routing details`}>
    <div className="desk-mixer-detail-title"><strong>{strip.name}</strong><span>Wires</span>{strip.owner.kind === "bus" && <button type="button" onClick={() => show({ type: "delete-bus", id: strip.id })}>Delete bus</button>}{strip.source && <><span>From {song.channels.find((c) => c.id === strip.source!.channel)?.name}, pad {strip.source.pad}</span><button type="button" onClick={() => show({ type: "delete-pad", id: strip.id })}>Return pad to kit</button></>}</div>
    <div className="desk-mixer-wires">{strip.wires.map((wire) => <div key={wire.id} className="desk-mixer-wire" onDragOver={dragOver} onDrop={(e) => drop(e, strip.owner, wire.id)}><span>{wire.name}</span><button type="button" aria-label={`Insert on ${wire.name}`} onClick={() => show({ type: "insert", owner: strip.owner, edge: wire.id })}>+ Insert</button><button type="button" onClick={() => show({ type: "branch", owner: strip.owner, edge: wire.id })}>Add a parallel branch</button></div>)}{strip.wires.length === 0 && <span>Add an insert to create the first wire.</span>}</div>
    {strip.kit && <div className="desk-mixer-pads" role="group" aria-label="Pads to their own strips"><span>Pads to their own strips</span>{Array.from({ length: 8 }, (_, i) => i + 1).map((pad) => {
      const child = song.channels.find((c) => c.source?.channel === strip.id && c.source.pad === pad);
      return <button type="button" key={pad} disabled={!!child} title={child ? `Already on ${child.name}` : `Create a strip for pad ${pad}`} onClick={() => run({ type: "pad", kit: strip.id, pad }, `Route pad ${pad}`)}>Pad {pad}{child ? " assigned" : ""}</button>;
    })}</div>}
  </section>;
}

function MixerMenu({ song, menu, run, close }: { song: Song; menu: Menu; run: Run; close: () => void }) {
  useFreezeMessage(menu.type === "channel" ? menu.id : undefined);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const opener = panel.current?.ownerDocument.activeElement;
    (panel.current?.querySelector<HTMLElement>("input") ?? panel.current?.querySelector<HTMLElement>("button:not([disabled])"))?.focus();
    return () => { if (opener instanceof HTMLElement && opener.isConnected) opener.focus(); };
  }, []);
  const [search, setSearch] = useState("");
  const [name, setName] = useState(menu.type === "bus" ? menu.kind === "return" ? "Return" : "Group" : "");
  const choose = (action: MixerAction, label: string) => { if (run(action, label)) close(); };
  const title = menu.type === "channel" ? "Track" : menu.type === "insert" ? "Add insert" : menu.type === "branch" ? "Add a parallel branch" : menu.type === "output" ? "Output" : menu.type === "key" ? "Key source" : menu.type === "bus" ? `New ${menu.kind}` : menu.type === "delete-pad" ? "Return pad to kit" : "Delete bus";
  return <div ref={panel} className="desk-mixer-menu" role="dialog" aria-label={title} onPointerDown={(e) => e.stopPropagation()}>
    <header><strong>{title}</strong><button type="button" aria-label="Close mixer menu" onClick={close}>×</button></header>
    {menu.type === "channel" && <><ContextList ctl="desk.mixer.track" items={freezeMenu(menu.id)} sub={undefined} onSub={() => {}} onClose={close} /><FreezeLine channel={menu.id} /></>}
    {(menu.type === "insert" || menu.type === "branch") && <><input autoFocus type="search" aria-label="Search effects and utilities" placeholder="Search effects and utilities" value={search} onChange={(e) => setSearch(e.target.value)} />{insertList(search).map((group) => <section key={group.category}><h3>{group.label}</h3>{group.modules.map((m) => <button type="button" key={m.id} onClick={() => menu.type === "branch" && menu.edge ? choose({ type: "branch", owner: menu.owner, module: m.id, edge: menu.edge }, `Parallel ${m.name}`) : choose({ type: "insert", owner: menu.owner, module: m.id, edge: menu.edge }, `Add ${m.name}`)}>{m.name}</button>)}</section>)}{insertList(search).length === 0 && <p>No effects or utilities match “{search}”.</p>}</>}
    {menu.type === "output" && outputChoices(song, menu.owner).map((option) => <div className="desk-mixer-choice" key={option.id ?? "master"}><button type="button" disabled={!!option.reason} onClick={() => choose({ type: "output", owner: menu.owner, to: option.id }, "Set output")}>{option.name}</button>{option.reason && <span>{option.reason}</span>}</div>)}
    {menu.type === "key" && <><p>Before fader reads after inserts. After fader includes level, pan and mute.</p>{keyChoices(song, menu.address).map((option) => <div className="desk-mixer-choice" key={option.id}><button type="button" disabled={!!option.reason} onClick={() => choose({ type: "key", address: menu.address, from: option.from, tap: option.tap }, "Set key source")}>{option.name}</button>{option.reason && <span>{option.reason}</span>}</div>)}</>}
    {menu.type === "bus" && <form onSubmit={(e) => { e.preventDefault(); choose({ type: "add-bus", kind: menu.kind, name }, `New ${menu.kind}`); }}><label>Bus name<input autoFocus value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></label><button type="submit">Create {menu.kind}</button></form>}
    {menu.type === "delete-bus" && <><p>{removeBusNotice(song, menu.id)}</p><button type="button" onClick={() => choose({ type: "remove-bus", id: menu.id }, "Delete bus")}>Delete bus</button><button type="button" onClick={close}>Cancel</button></>}
    {menu.type === "delete-pad" && <><p>The pad will play in its parent kit again. This strip, its inserts, sends and cables will be removed. One undo restores them.</p><button type="button" onClick={() => choose({ type: "remove-pad", channel: menu.id }, "Return pad to kit")}>Return pad to kit</button><button type="button" onClick={close}>Cancel</button></>}
  </div>;
}

registerBody("mixer", MixerWindow);
