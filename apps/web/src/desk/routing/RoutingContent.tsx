import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type MouseEvent } from "react";
import type { NodeAddress, Song } from "@creation-studio/synth";
import { synthStore } from "../../pages/Synth/store.ts";
import type { Owner } from "../../pages/Synth/fx.ts";
import { ContextMenu } from "../ContextMenu.tsx";
import { isDeskDrag, readDrag } from "../drag.ts";
import { insertList, keyChoices, outputChoices, sendChoices } from "../mixer/model.ts";
import { openPlugin } from "../workspace.ts";
import { fitViewport, placedNode, planRoutingAction, portPoint, routingGraph, wirePath, worldPoint, zoomViewport, type Endpoint, type GraphNode, type GraphWire, type Point, type Positions, type RoutingAction, type Viewport } from "./model.ts";
import "./routing.css";

export type Menu = Point & (
  | { type: "wire"; wire: GraphWire }
  | { type: "node" | "move"; node: GraphNode }
  | { type: "effects"; wire: GraphWire; branch: boolean }
  | { type: "key"; address: NodeAddress }
  | { type: "output" | "send"; owner: Owner }
  | { type: "edge"; wire: GraphWire }
);
type Gesture = { pointer: number; start: Point; moved: boolean } & (
  | { type: "pan"; view: Viewport }
  | { type: "node"; node: GraphNode }
  | { type: "connect"; from: Endpoint }
);
type Run = (action: RoutingAction, label: string) => boolean;

export function RoutingContent({ song }: { song: Song }) {
  const graph = useMemo(() => routingGraph(song), [song]);
  const [positions, setPositions] = useState<Positions>({});
  const [view, setView] = useState<Viewport>({ x: 16, y: 16, scale: 0.6 });
  const [menu, setMenu] = useState<Menu>();
  const [problem, setProblem] = useState<string>();
  const [preview, setPreview] = useState<{ from: Endpoint; point: Point }>();
  const section = useRef<HTMLElement>(null), svg = useRef<SVGSVGElement>(null);
  const gesture = useRef<Gesture | undefined>(undefined);
  const suppressClick = useRef(false);
  const current = useRef({ graph, positions });
  current.current = { graph, positions };
  const close = useCallback(() => setMenu(undefined), []);
  const fit = () => {
    const rect = svg.current?.getBoundingClientRect();
    if (rect?.width && rect.height) setView(fitViewport(current.current.graph, current.current.positions, rect.width, rect.height));
  };
  useEffect(() => { fit(); }, []);
  // React wheel handlers are passive in browsers; prevent the page's Ctrl-wheel zoom here.
  useEffect(() => {
    const element = svg.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault(); event.stopPropagation();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientHeight : 1;
      const rect = element.getBoundingClientRect();
      if (event.ctrlKey || event.metaKey) setView((v) => zoomViewport(v, { x: event.clientX - rect.left, y: event.clientY - rect.top }, event.deltaY * unit));
      else setView((v) => ({ ...v, x: v.x - (event.shiftKey ? event.deltaY : event.deltaX) * unit, y: v.y - (event.shiftKey ? 0 : event.deltaY) * unit }));
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, []);
  const run: Run = (action, label) => {
    const plan = planRoutingAction(synthStore.getState().song, action);
    if (plan.problem) { setProblem(plan.problem); return false; }
    const ok = !plan.commands.length || synthStore.getState().edit(label, plan.commands);
    setProblem(ok ? undefined : synthStore.getState().error ?? "The routing edit was refused.");
    return ok;
  };
  const local = (event: { clientX: number; clientY: number }): Point => {
    const rect = svg.current?.getBoundingClientRect();
    return { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) };
  };
  const menuPoint = (event: MouseEvent): Point => {
    const rect = section.current?.getBoundingClientRect();
    return { x: Math.max(8, Math.min(event.clientX - (rect?.left ?? 0), (rect?.width ?? 400) - 310)), y: Math.max(48, Math.min(event.clientY - (rect?.top ?? 0), (rect?.height ?? 500) - 280)) };
  };
  const show = (next: Menu) => { setProblem(undefined); setMenu(next); };
  const capture = (event: ReactPointerEvent, next: Gesture) => {
    if (event.button !== 0) return;
    event.preventDefault(); event.stopPropagation(); suppressClick.current = false;
    gesture.current = next; svg.current?.setPointerCapture(event.pointerId);
  };
  const move = (event: ReactPointerEvent) => {
    const active = gesture.current;
    if (!active || active.pointer !== event.pointerId) return;
    const point = local(event), dx = point.x - active.start.x, dy = point.y - active.start.y;
    active.moved ||= Math.hypot(dx, dy) > 4;
    if (active.type === "pan") setView({ ...active.view, x: active.view.x + dx, y: active.view.y + dy });
    if (active.type === "node" && active.moved) setPositions((p) => ({ ...p, [active.node.id]: { x: active.node.x + dx / view.scale, y: active.node.y + dy / view.scale } }));
    if (active.type === "connect") setPreview({ from: active.from, point: worldPoint(point, view) });
  };
  const finish = (event: ReactPointerEvent, cancelled = false) => {
    const active = gesture.current;
    if (!active || active.pointer !== event.pointerId) return;
    gesture.current = undefined; setPreview(undefined);
    suppressClick.current = active.moved || active.type === "connect";
    if (svg.current?.hasPointerCapture(event.pointerId)) svg.current.releasePointerCapture(event.pointerId);
    if (cancelled) {
      if (active.type === "node") setPositions((p) => ({ ...p, [active.node.id]: { x: active.node.x, y: active.node.y } }));
      if (active.type === "pan") setView(active.view);
      return;
    }
    // Pointer capture retargets the click to SVG. Open here only for a stationary module press.
    if (active.type === "node" && !active.moved && active.node.address) { suppressClick.current = true; openPlugin(active.node.address); }
    if (active.type === "connect") {
      const hit = (svg.current?.ownerDocument ?? document).elementFromPoint(event.clientX, event.clientY)?.closest<SVGElement>("[data-routing-port]");
      const node = hit?.getAttribute("data-routing-node"), port = hit?.getAttribute("data-routing-port");
      if (node && port) run({ type: "connect", from: active.from, to: { node, port } }, "Connect audio");
      else setProblem("Drop on an input port to connect audio.");
    }
  };
  const nodes = graph.nodes.map((n) => placedNode(n, positions));
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const endpoint = (end: Endpoint, direction: "in" | "out") => { const node = nodeMap.get(end.node); return node ? portPoint(node, end.port, direction) : undefined; };
  const contextRun = (id: string) => {
    if (!menu) return;
    if (menu.type === "wire") {
      const wire = menu.wire;
      if (id === "insert" || id === "branch") show({ ...menu, type: "effects", branch: id === "branch" });
      if (id === "edge") show({ ...menu, type: "edge" });
      if (id === "output" || id === "send") show({ ...menu, type: id, owner: wire.owner });
      if (id === "delete") {
        if (wire.kind === "audio") run({ type: "disconnect", owner: wire.owner, patch: wire.patch!, edge: wire.edge }, "Delete audio wire");
        if (wire.kind === "output") run({ type: "output", owner: wire.owner, to: null }, "Route output to Master");
        if (wire.kind === "send") run({ type: "remove-send", owner: wire.owner, bus: wire.bus! }, "Delete send");
      }
    }
    if (menu.type === "node" && menu.node.address) {
      if (id === "bypass") run({ type: "bypass", address: menu.node.address, on: !menu.node.bypass }, "Toggle bypass");
      if (id === "remove") run({ type: "remove-insert", address: menu.node.address }, "Remove effect");
      if (id === "move") show({ ...menu, type: "move" });
    }
  };
  const wireMenu = (wire: GraphWire, point: Point) => {
    if (wire.kind === "source") { setProblem("This wire shows the instrument or pad feeding its inserts. Edit effects on the patch's audio wires."); return; }
    if (wire.kind === "key") { const address = nodeMap.get(wire.to.node)?.address; if (address) show({ ...point, type: "key", address }); return; }
    show({ ...point, type: "wire", wire });
  };
  const contextItems = menu?.type === "wire" ? (menu.wire.kind === "audio" ? [{ id: "insert", label: "Insert effect…" }, { id: "branch", label: "Add a parallel branch…" }, ...(menu.wire.edge ? [{ id: "edge", label: "Wire settings…" }] : []), { id: "delete", label: "Delete wire" }] : [{ id: menu.wire.kind, label: menu.wire.kind === "output" ? "Route output…" : "Add or edit send…" }, { id: "delete", label: menu.wire.kind === "output" ? "Route to Master" : "Delete wire" }]) : menu?.type === "node" ? [{ id: "bypass", label: menu.node.bypass ? "Enable" : "Bypass" }, { id: "remove", label: "Remove" }, { id: "move", label: "Move to…" }] : [];
  return <section ref={section} className="desk-routing" aria-label="Routing" data-ctl="desk.routing" onKeyDown={(event) => {
    if (event.key === "Escape") { event.stopPropagation(); close(); setPreview(undefined); gesture.current = undefined; }
  }}>
    <header className="desk-routing-toolbar"><span>Audio routing</span><span>{song.channels.length} channels, {song.buses.length} buses</span><button type="button" onClick={fit}>Fit</button><button type="button" onClick={() => { setPositions({}); const rect = svg.current?.getBoundingClientRect(); if (rect) setView(fitViewport(graph, {}, rect.width, rect.height)); }}>Reset layout</button><span className="desk-routing-zoom">{Math.round(view.scale * 100)}%</span></header>
    <svg ref={svg} className="desk-routing-canvas" aria-label="Song audio graph" onPointerDown={(event) => {
      if (event.button === 0) { close(); capture(event, { type: "pan", pointer: event.pointerId, start: local(event), moved: false, view }); }
    }} onPointerMove={move} onPointerUp={(event) => finish(event)} onPointerCancel={(event) => finish(event, true)} onLostPointerCapture={() => { gesture.current = undefined; setPreview(undefined); }}>
      <g transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
        {graph.columns.map((column) => <g key={column.id} className="desk-routing-column" data-owner={column.id} transform={`translate(${column.x} 40)`}>
          <text className="desk-routing-column-name">{column.name}</text><text y={19} className="desk-routing-column-kind">{column.kind === "return" || column.kind === "group" ? `${column.kind} bus` : column.kind}</text>
          {column.owner.kind !== "master" && (["output", "send"] as const).map((type, i) => <g key={type} role="button" tabIndex={0} aria-label={`${column.name} ${type}`} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => show({ ...menuPoint(e), type, owner: column.owner })} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); show({ x: 12, y: 48, type, owner: column.owner }); } }}><rect x={88 + i * 44} y={5} width={40} height={22} rx={4} /><text x={108 + i * 44} y={20} textAnchor="middle">{type === "output" ? "Out" : "Send"}</text></g>)}
        </g>)}
        {graph.wires.map((wire) => {
          const from = endpoint(wire.from, "out"), to = endpoint(wire.to, "in");
          if (!from || !to) return null;
          const path = wirePath(from, to);
          return <g key={wire.id} className={`desk-routing-wire is-${wire.kind}${wire.on ? "" : " is-off"}${wire.delaySamples ? " is-delayed" : ""}`} data-wire={wire.id}>
            <title>{wire.name}{wire.delaySamples ? `, delay ${wire.delaySamples} samples` : ""}{wire.gain === undefined ? "" : `, gain ${wire.gain}`}</title><path className="desk-routing-wire-line" d={path} /><path className="desk-routing-wire-hit" d={path} tabIndex={0} role="button" aria-label={wire.name} onPointerDown={(e) => e.stopPropagation()} onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); wireMenu(wire, menuPoint(e)); }} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); wireMenu(wire, { x: 12, y: 48 }); } }} onDragOver={(e) => { if (isDeskDrag(e.dataTransfer)) { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = "copy"; } }} onDrop={(e) => {
              e.preventDefault(); e.stopPropagation();
              const payload = readDrag(e.dataTransfer, ["module"]);
              if (!payload) setProblem("Drop an effect or utility module onto an audio wire.");
              else if (wire.kind !== "audio") setProblem("Drop the module on a patch audio wire to insert an effect.");
              else run({ type: "insert", owner: wire.owner, patch: wire.patch!, edge: wire.edge, module: payload.module }, "Drop insert");
            }} />
          </g>;
        })}
        {nodes.map((node) => <g key={node.id} className={`desk-routing-node${node.address ? " is-module" : " is-end"}${node.bypass ? " is-bypassed" : ""}`} data-routing-node={node.id} transform={`translate(${node.x} ${node.y})`}>
          <g role={node.address ? "button" : undefined} tabIndex={node.address ? 0 : undefined} aria-label={node.address ? `Open ${node.name}` : node.name} onPointerDown={(e) => capture(e, { type: "node", pointer: e.pointerId, start: local(e), moved: false, node })} onClick={() => { if (suppressClick.current) { suppressClick.current = false; return; } if (node.address) openPlugin(node.address); }} onKeyDown={(e) => { if (node.address && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openPlugin(node.address); } }} onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); if (node.address) show({ ...menuPoint(e), type: "node", node }); }}>
            <rect className="desk-routing-box" width={node.width} height={node.height} rx={7} /><text x={12} y={22} className="desk-routing-node-name">{node.name.length > 23 ? `${node.name.slice(0, 22)}…` : node.name}</text><title>{node.name}{node.bypass ? ", bypassed" : ""}</title>
          </g>
          {node.ports.map((port) => {
            const p = portPoint(node, port.name), x = p.x - node.x, y = p.y - node.y, key = port.role === "key";
            return <g key={`${port.direction}/${port.name}`} className={`desk-routing-port is-${port.kind}${key ? " is-key" : ""}`} data-routing-node={node.id} data-routing-port={port.name} role="button" tabIndex={0} aria-label={`${node.name} ${port.name}, ${key ? "key" : port.kind} ${port.direction}`} onPointerDown={(e) => {
              e.stopPropagation();
              if (port.direction === "out") capture(e, { type: "connect", pointer: e.pointerId, start: local(e), moved: false, from: { node: node.id, port: port.name } });
            }} onClick={(e) => { e.stopPropagation(); if (key && node.address) show({ ...menuPoint(e), type: "key", address: node.address }); }} onKeyDown={(e) => { if (key && node.address && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); show({ x: 12, y: 48, type: "key", address: node.address }); } }}>
              <circle className="desk-routing-port-hit" cx={x} cy={y} r={12} />
              {key ? <path className="desk-routing-port-mark" d={`M ${x - 5} ${y - 6} L ${x + 6} ${y - 6} L ${x + 6} ${y + 6} L ${x - 5} ${y + 6} L ${x} ${y} Z`} /> : port.kind === "event" ? <rect className="desk-routing-port-mark" x={x - 5} y={y - 5} width={10} height={10} /> : port.kind === "mod" ? <path className="desk-routing-port-mark" d={`M ${x - 6} ${y} L ${x - 3} ${y - 5} L ${x + 3} ${y - 5} L ${x + 6} ${y} L ${x + 3} ${y + 5} L ${x - 3} ${y + 5} Z`} /> : <circle className="desk-routing-port-mark" cx={x} cy={y} r={5} />}
              <text x={port.direction === "in" ? 12 : node.width - 12} y={y + 4} textAnchor={port.direction === "in" ? "start" : "end"}>{port.name}</text><title>{key ? "Choose a key source" : `${port.kind} ${port.direction}, ${port.channels} channel${port.channels === 1 ? "" : "s"}`}</title>
            </g>;
          })}
        </g>)}
        {preview && (() => { const from = endpoint(preview.from, "out"); return from ? <path className="desk-routing-preview" d={wirePath(from, preview.point)} /> : null; })()}
      </g>
    </svg>
    <footer className={`desk-routing-status${problem ? " is-problem" : ""}`} role={problem ? "alert" : "status"}>{problem ?? "Wheel pans, Ctrl-wheel zooms. Drag empty space to pan, boxes to arrange, output dots to input dots to wire. Right-click a wire for effects. Layout stays in this window."}</footer>
    {menu && (menu.type === "wire" || menu.type === "node") && <ContextMenu label={menu.type === "wire" ? "Wire actions" : "Node actions"} commands={contextItems.map((item) => ({ ...item, menu: "Routing" }))} x={menu.x} y={menu.y} onClose={close} onRun={contextRun} />}
    {menu && menu.type !== "wire" && menu.type !== "node" && <RoutingPicker key={JSON.stringify(menu)} menu={menu} song={song} graph={graph} run={run} close={close} />}
  </section>;
}

export function RoutingPicker({ menu, song, graph, run, close }: { menu: Menu; song: Song; graph: ReturnType<typeof routingGraph>; run: Run; close(): void }) {
  const [search, setSearch] = useState("");
  const [delay, setDelay] = useState(menu.type === "edge" ? menu.wire.delaySamples : 0);
  const [gain, setGain] = useState(menu.type === "edge" ? menu.wire.gain ?? 1 : 1);
  const [sendDb, setSendDb] = useState(-12), [pre, setPre] = useState(false);
  const panel = useRef<HTMLElement>(null);
  useEffect(() => { panel.current?.querySelector<HTMLElement>("input, button")?.focus(); }, []);
  const pick = (action: RoutingAction, label: string) => { if (run(action, label)) close(); };
  const title = menu.type === "effects" ? menu.branch ? "Add a parallel branch" : "Insert effect" : menu.type === "move" ? "Move to a wire" : menu.type === "key" ? "Key source" : menu.type === "edge" ? "Wire settings" : menu.type === "send" ? "Add or edit send" : "Output";
  return <aside ref={panel} className="desk-routing-picker" role="dialog" aria-label={title} style={{ left: menu.x, top: menu.y }} onPointerDown={(e) => e.stopPropagation()}>
    <header><span>{title}</span><button type="button" onClick={close} aria-label="Close routing picker">×</button></header>
    {menu.type === "effects" && <><input aria-label="Search effects" placeholder="Search effects and utilities" value={search} onChange={(e) => setSearch(e.target.value)} />{insertList(search).map((group) => <div key={group.category}><p>{group.label}</p>{group.modules.map((module) => <button type="button" key={module.id} onClick={() => pick({ type: menu.branch ? "branch" : "insert", owner: menu.wire.owner, patch: menu.wire.patch!, module: module.id, edge: menu.wire.edge }, menu.branch ? "Add parallel branch" : "Insert effect")}>{module.name}</button>)}</div>)}{!insertList(search).length && <p>No matching effects or utilities.</p>}</>}
    {menu.type === "key" && keyChoices(song, menu.address).map((choice) => <div key={choice.id}><button type="button" disabled={!!choice.reason} title={choice.reason} onClick={() => pick({ type: "key", address: menu.address, from: choice.from, tap: choice.tap }, "Set key source")}>{choice.name}</button>{choice.reason && <small>{choice.reason}</small>}</div>)}
    {menu.type === "output" && outputChoices(song, menu.owner).map((choice) => <div key={choice.id ?? "master"}><button type="button" disabled={!!choice.reason} title={choice.reason} onClick={() => pick({ type: "output", owner: menu.owner, to: choice.id }, "Set output")}>{choice.name}</button>{choice.reason && <small>{choice.reason}</small>}</div>)}
    {menu.type === "send" && <><label>Send level (dB)<input type="number" min={-96} max={12} step={1} value={Number.isFinite(sendDb) ? sendDb : ""} onChange={(e) => setSendDb(e.target.valueAsNumber)} /></label><button type="button" aria-pressed={pre} onClick={() => setPre(!pre)}>{pre ? "Before fader" : "After fader"}</button>{sendChoices(song, menu.owner).map((choice) => <div key={choice.id}><button type="button" disabled={!!choice.reason || !Number.isFinite(sendDb)} title={choice.reason} onClick={() => pick({ type: "send", owner: menu.owner, bus: choice.id, change: { levelDb: sendDb, pre, on: true } }, "Set send")}>{choice.name}</button>{choice.reason && <small>{choice.reason}</small>}</div>)}</>}
    {menu.type === "move" && menu.node.address && <>{graph.wires.filter((wire) => wire.kind === "audio" && wire.edge && wire.patch === menu.node.patch && wire.from.node.startsWith(menu.node.id.slice(0, menu.node.id.lastIndexOf("/") + 1))).map((wire) => {
      const action: RoutingAction = { type: "move", address: menu.node.address!, edge: wire.edge! }, reason = planRoutingAction(song, action).problem;
      return <div key={wire.id}><button type="button" disabled={!!reason} title={reason} onClick={() => pick(action, "Move effect")}>{wire.name}</button>{reason && <small>{reason}</small>}</div>;
    })}<small>Choose a wire in this patch. Drag the box to change its visual position.</small></>}
    {menu.type === "edge" && <><label>Delay (samples)<input type="number" min={0} max={96000} step={1} value={Number.isFinite(delay) ? delay : ""} onChange={(e) => setDelay(e.target.valueAsNumber)} /></label><label>Gain<input type="number" min={0} max={4} step={0.05} value={Number.isFinite(gain) ? gain : ""} onChange={(e) => setGain(e.target.valueAsNumber)} /></label><small>A feedback loop needs at least 128 samples of delay.</small><button type="button" disabled={!Number.isFinite(delay) || !Number.isFinite(gain)} onClick={() => pick({ type: "edge", owner: menu.wire.owner, patch: menu.wire.patch!, edge: menu.wire.edge!, delaySamples: delay, gain }, "Set audio wire")}>Apply</button></>}
  </aside>;
}
