// The instrument-window insert chain. This is deliberately only a song view: routing
// remains in the four established routing commands, so every gesture is one undo step.
import { addressKey, type Command, type NodeAddress, type PatchNode, type Song } from "@creation-studio/synth";
import { planGraph } from "@creation-studio/synth/graph";
import { useState, type DragEvent } from "react";
import { synthStore } from "../../pages/Synth/store.ts";
import { MODULE_CATALOG, specOf } from "../catalog.ts";
import { isDeskDrag, readEffectDrag, readDrag } from "../drag.ts";
import { DRAG_MIME, type DragPayload } from "../registry.ts";
import { sagIds } from "../sag/ids.ts";
import { openPlugin } from "../workspace.ts";
import "./fx-strip.css";

export type FxStripEdit = (label: string, commands: Command[]) => boolean;

type ChainItem = {
  node: PatchNode;
  address: NodeAddress;
  name: string;
  /** The wire before this chip and the wire after it in the audible order. */
  before?: string;
  after?: string;
  /** The wire to move this chip onto to go one place earlier / later (never a wire this chip is on). */
  earlier?: string;
  later?: string;
  prev?: string;
  next?: string;
};

const effectMenu = MODULE_CATALOG.filter((module) => module.category === "effect");
const nodeId = (module: string, used: readonly string[]) => {
  let id = module;
  for (let n = 2; used.includes(id); n += 1) id = `${module}${n}`;
  return id;
};

/** The channel insert graph in its planned signal order, with disconnected nodes still reachable. */
export function fxChain(song: Song, channelId: string): ChainItem[] {
  const channel = song.channels.find((item) => item.id === channelId);
  if (!channel) return [];
  const patch = channel.inserts;
  const audio = patch.edges.filter((edge) => edge.kind === "audio" && "port" in edge.to);
  const graph = planGraph(patch.nodes.map((node) => ({ id: node.id, ports: specOf(node.module.id)?.ports ?? [], latency: 0 })), audio as Parameters<typeof planGraph>[1]);
  const ids = [...new Set([...graph.order, ...patch.nodes.map((node) => node.id)])];
  return ids.flatMap((id, index) => {
    const node = patch.nodes.find((item) => item.id === id);
    if (!node) return [];
    const before = audio.find((edge) => edge.to.node === id)?.id;
    const next = ids[index + 1];
    const prev = ids[index - 1];
    const after = audio.find((edge) => edge.from.node === id)?.id;
    // Earlier: the wire into the previous node. Later: the wire leaving the next node (as moveHqFx does).
    const earlier = prev ? audio.find((edge) => edge.to.node === prev)?.id : undefined;
    const later = next ? audio.find((edge) => edge.from.node === next)?.id : undefined;
    return [{ node, address: { owner: { kind: "channel", id: channelId }, patch: "inserts", node: id }, name: MODULE_CATALOG.find((module) => module.id === node.module.id)?.name ?? node.module.id, before, after, earlier, later, prev, next }];
  });
}

export function appendEffect(song: Song, channelId: string, module: string): { address: NodeAddress; commands: Command[] } {
  const channel = song.channels.find((item) => item.id === channelId);
  const descriptor = effectMenu.find((item) => item.id === module);
  if (!channel) throw new Error("That channel is no longer in the song.");
  if (!descriptor) throw new Error("Choose an effect from the effects browser.");
  const id = nodeId(module, [...(channel.instrument?.nodes ?? []), ...channel.inserts.nodes].map((node) => node.id));
  const address: NodeAddress = { owner: { kind: "channel", id: channelId }, patch: "inserts", node: id };
  return { address, commands: [{ op: "add_insert", owner: address.owner, patch: "inserts", node: { id, module: { id: module, version: descriptor.version }, params: {} } }] };
}

export function bypassEffect(address: NodeAddress, on: boolean): Command[] { return [{ op: "set_bypass", address, on }]; }
export function removeEffect(address: NodeAddress): Command[] { return [{ op: "remove_insert", address }]; }
export function moveEffect(address: NodeAddress, onEdge: string): Command[] { return [{ op: "move_insert", address, onEdge }]; }

/** A drop on a chip's near (left) or far half: the move, labelled with the DRAGGED effect; none when it changes nothing. */
export function dropMove(items: ChainItem[], moved: NodeAddress, target: ChainItem, near: boolean): { label: string; commands: Command[] } | undefined {
  const edge = near ? target.before : target.after;
  // Dropping on the wire the dragged chip already sits on changes nothing (and move_insert refuses it).
  if (!edge || (near ? target.prev : target.next) === moved.node) return undefined;
  const name = items.find((item) => item.node.id === moved.node)?.name ?? moved.node;
  return { label: `Move ${name}`, commands: moveEffect(moved, edge) };
}

const sameChannelInsert = (payload: DragPayload | undefined, channelId: string): payload is Extract<DragPayload, { kind: "node" }> => payload?.kind === "node" && payload.address.patch === "inserts" && payload.address.owner.kind === "channel" && payload.address.owner.id === channelId;

function chainAddress(song: Song, channelId: string): string {
  const root = song.channels.find((channel) => channel.id === channelId)?.instrument?.nodes[0]?.id ?? "instrument";
  return addressKey({ owner: { kind: "channel", id: channelId }, patch: "instrument", node: root });
}

export function FxStrip({ song, channelId, edit = (label, commands) => synthStore.getState().edit(label, commands) }: { song: Song; channelId: string; edit?: FxStripEdit }) {
  const [menu, setMenu] = useState(false);
  const items = fxChain(song, channelId);
  const sagAddress = chainAddress(song, channelId);
  const add = (module: string, open = true) => {
    try {
      const next = appendEffect(song, channelId, module);
      if (edit(`Add ${effectMenu.find((item) => item.id === module)?.name ?? module}`, next.commands)) {
        setMenu(false);
        if (open) openPlugin(next.address);
      }
    } catch { /* The store shows a routing refusal; a stale window has nothing to add to. */ }
  };
  const drop = (event: DragEvent, target?: ChainItem) => {
    event.preventDefault();
    event.stopPropagation();
    const effect = readEffectDrag(event.dataTransfer);
    if (effect) { add(effect.module, false); return; }
    const moved = readDrag(event.dataTransfer, ["node"]);
    if (!sameChannelInsert(moved, channelId) || !target || moved.address.node === target.node.id) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const move = dropMove(items, moved.address, target, event.clientX < rect.left + rect.width / 2);
    if (move) edit(move.label, move.commands);
  };
  const dragOver = (event: DragEvent) => {
    if (!isDeskDrag(event.dataTransfer)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  };
  return <section className="desk-fx-strip" aria-label="Effects chain" onDragOver={dragOver} onDrop={drop}>
    <span className="desk-fx-strip-label">FX</span>
    <div className="desk-fx-strip-scroll" role="list" aria-label="Effects in signal order">
      {items.map((item) => <div className={`desk-fx-chip${item.node.bypass ? " is-bypassed" : ""}`} role="listitem" key={item.node.id} onDragOver={dragOver} onDrop={(event) => drop(event, item)}>
        <button type="button" className="desk-fx-chip-name" draggable data-sag-id={sagIds.face("chain.open", sagAddress, item.node.id)} onDragStart={(event) => { event.dataTransfer.setData(DRAG_MIME, JSON.stringify({ kind: "node", address: item.address })); event.dataTransfer.effectAllowed = "move"; }} onClick={() => openPlugin(item.address)} title={item.node.module.id === "chaincanvas" ? `Open the ${item.name} canvas. Drag left or right to reorder.` : `Open ${item.name}. Drag left or right to reorder.`}>{item.name}{item.node.module.id === "chaincanvas" && <span className="desk-fx-chip-mark" data-canvas-mark="true">canvas</span>}</button>
        <button type="button" className="desk-fx-chip-lamp" data-sag-id={sagIds.face("chain.bypass", sagAddress, item.node.id)} aria-label={`Bypass ${item.name}`} aria-pressed={item.node.bypass} title={item.node.bypass ? `${item.name} is bypassed` : `${item.name} is on`} onClick={() => edit(`${item.name} bypass`, bypassEffect(item.address, !item.node.bypass))}><span aria-hidden="true">●</span></button>
        <span className="desk-fx-chip-secondary">
          <button type="button" className="desk-fx-chip-remove" data-sag-id={sagIds.face("chain.remove", sagAddress, item.node.id)} aria-label={`Remove ${item.name}`} onClick={() => edit(`Remove ${item.name}`, removeEffect(item.address))}>×</button>
          <span className="desk-fx-chip-move" aria-label={`Move ${item.name}`}>
          <button type="button" data-sag-id={sagIds.face("chain.move-earlier", sagAddress, item.node.id)} aria-label={`Move ${item.name} earlier`} disabled={!item.earlier} onClick={() => item.earlier && edit(`Move ${item.name} earlier`, moveEffect(item.address, item.earlier))}>←</button>
          <button type="button" data-sag-id={sagIds.face("chain.move-later", sagAddress, item.node.id)} aria-label={`Move ${item.name} later`} disabled={!item.later} onClick={() => item.later && edit(`Move ${item.name} later`, moveEffect(item.address, item.later))}>→</button>
          </span>
        </span>
      </div>)}
      {items.length === 0 && <span className="desk-fx-empty">No effects</span>}
    </div>
    <div className="desk-fx-add">
      <button type="button" data-sag-id={sagIds.face("chain.add", sagAddress)} aria-label="Add effect" aria-expanded={menu} aria-haspopup="menu" onClick={() => setMenu((open) => !open)}>+</button>
      {menu && <div className="desk-fx-menu" role="menu" aria-label="Add effect"><strong>Effects</strong>{effectMenu.map((effect) => <button type="button" role="menuitem" key={effect.id} data-sag-id={sagIds.face("chain.choose", sagAddress, effect.id)} onClick={() => add(effect.id)}>{effect.name}</button>)}</div>}
    </div>
  </section>;
}
