import { cableJourney } from "../../debug/reporters.ts";
import { useCallback, useEffect, useId, useRef, useState, type RefObject } from "react";
import { allNodes, type Connection, type Song, type WindowState } from "@creation-studio/synth";
import { synthStore, useSynth } from "../../pages/Synth/store.ts";
import { loadModuleFacts, useModules } from "../../pages/Synth/modules.ts";
import { addCable, sourceName, targetCatalog } from "../../pages/Synth/bay.ts";
import { cableSourceChoices } from "../panels/model.ts";
import { useWorkspace } from "../workspace.ts";
import { sourceAnchor, targetAnchor } from "./anchors.ts";
import { COLOURS, cableDragged, cableGeometry, cableOpacity, cablePath, portShape, type Anchor, type Box, type CableMode, type Point } from "./geometry.ts";
import { targetName, cableWords } from "./model.ts";
import { CablePopover } from "./CablePopover.tsx";
import { useWire } from "../../pages/Synth/wire.ts";
import "./cables.css";

type Snapshot = { anchors: ReadonlyMap<string, Anchor>; boxes: Box[]; width: number; height: number };
const blank: Snapshot = { anchors: new Map(), boxes: [], width: 0, height: 0 };
const rectangle = (r: { x: number; y: number; w: number; h: number }) => `M ${r.x} ${r.y} h ${r.w} v ${r.h} h ${-r.w} Z`;

function EndPort({ point, kind }: { point: Point; kind: Connection["source"]["kind"] }) {
  const shape = portShape(kind);
  return shape === "square" ? <rect x={point.x - 4} y={point.y - 4} width={8} height={8} /> : shape === "round" ? <circle cx={point.x} cy={point.y} r={4} /> : <path d={`M ${point.x - 5} ${point.y} l 2.5 -4.3 h 5 l 2.5 4.3 l -2.5 4.3 h -5 Z`} />;
}

/** Presentation is separate from measurement so server renders and geometry tests need no DOM. */
export function CableDrawing({ song, snapshot, mode, focused, hovered, onHover, onOpen }: {
  song: Song; snapshot: Snapshot; mode: CableMode; focused?: string; hovered?: string;
  onHover?(id: string | undefined): void; onOpen?(cable: Connection, point: Point): void;
}) {
  const prefix = useId().replace(/:/g, "");
  if (mode === "off") return null;
  return <svg className="desk-cable-svg" width={snapshot.width} height={snapshot.height} aria-label="Patch bay cables">
    {song.connections.map((c, index) => {
      const sourceKey = sourceAnchor(c.source), targetKey = targetAnchor(song, c.target);
      const source = snapshot.anchors.get(sourceKey), target = targetKey ? snapshot.anchors.get(targetKey) : undefined;
      const g = cableGeometry(source, target, snapshot.width, snapshot.height);
      if (!g) return null;
      const opacity = cableOpacity(mode, g.ends, focused, hovered === c.id || hovered === sourceKey || hovered === targetKey);
      const clip = `${prefix}-cable-${index}`;
      // Subtract the UNION of other window rectangles with nested clips. Even-odd holes in ONE path
      // would re-expose overlapping windows. Clips also suppress hits in the hidden areas (SVG masks don't).
      const obstacles = snapshot.boxes.filter((b) => !g.ends.includes(b.id));
      let drawing = <g data-cable={c.id} opacity={opacity} style={{ color: COLOURS[c.source.kind] }}>
        <title>{cableWords(song, c)}</title>
        <path className="desk-cable-hit" d={g.path} tabIndex={0} role="button" aria-label={cableWords(song, c)} onPointerEnter={() => onHover?.(c.id)} onPointerLeave={() => onHover?.(undefined)} onFocus={() => onHover?.(c.id)} onBlur={() => onHover?.(undefined)} onClick={(e) => { e.stopPropagation(); onOpen?.(c, { x: (g.a.x + g.b.x) / 2, y: (g.a.y + g.b.y) / 2 }); }} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); onOpen?.(c, g.a); } }} />
        <path className="desk-cable-path" d={g.path} strokeDasharray={c.on ? undefined : "5 5"} />
        <g className="desk-cable-ports"><EndPort point={g.a} kind={c.source.kind} /><EndPort point={g.b} kind={c.source.kind} /></g>
        {g.stub && <text className="desk-cable-stub" x={g.labelAt.x + 7} y={g.labelAt.y - 7}>{!source ? sourceName(song, c.source) : targetName(song, c)}</text>}
      </g>;
      for (let i = 0; i < obstacles.length; i++) drawing = <g clipPath={`url(#${clip}-${i})`}>{drawing}</g>;
      return <g key={c.id}><defs>{obstacles.map((box, i) => <clipPath key={box.id} id={`${clip}-${i}`} clipPathUnits="userSpaceOnUse"><path clipRule="evenodd" d={`${rectangle({ x: 0, y: 0, w: snapshot.width, h: snapshot.height })} ${rectangle(box)}`} /></clipPath>)}</defs>{drawing}</g>;
    })}
  </svg>;
}

/** One queued RAF measures all anchors after an invalidation, then goes idle. No perpetual measurement loop. */
export function CableLayer({ bench }: { bench: RefObject<HTMLDivElement | null> }) {
  const song = useSynth((s) => s.song), windows = useWorkspace((s) => s.windows);
  const mode = useWorkspace((s) => s.cableMode), focused = useWorkspace((s) => s.focused);
  const facts = useModules((s) => s.facts);
  const moduleIds = [...new Set([...allNodes(song)].map(({ node }) => node.module.id))].sort().join(",");
  useEffect(() => { if (moduleIds) void loadModuleFacts(moduleIds.split(",")); }, [moduleIds]);
  const [snapshot, setSnapshot] = useState<Snapshot>(blank);
  const [hovered, setHovered] = useState<string>();
  const [open, setOpen] = useState<{ id: string; x: number; y: number }>();
  const [drag, setDrag] = useState<{ key: string; from: Point; to: Point }>();
  const current = useRef({ song, windows, mode }); current.current = { song, windows, mode };
  const invalidate = useRef<() => void>(() => undefined);
  const close = useCallback(() => setOpen(undefined), []);
  useEffect(() => { close(); setDrag(undefined); }, [song.id, mode === "off", close]);
  useEffect(() => {
    const root = bench.current;
    if (!root) return;
    const view = root.ownerDocument.defaultView!;
    let frame: number | undefined;
    const measure = () => {
      frame = undefined;
      const r = root.getBoundingClientRect(), anchors = new Map<string, Anchor>(), boxes: Box[] = [];
      const sections = Array.from(root.children).filter((el) => el.classList.contains("desk-window"));
      sections.forEach((section, i) => {
        const win: WindowState | undefined = current.current.windows[i];
        if (!win || win.minimised || (section as HTMLElement).hidden) return;
        const box = section.getBoundingClientRect();
        boxes.push({ id: win.id, x: box.left - r.left, y: box.top - r.top, w: box.width, h: box.height });
        if (win.detached) return;
        for (const port of section.querySelectorAll<HTMLElement>("[data-port]")) {
          if (port.getClientRects().length === 0) continue;
          const p = port.getBoundingClientRect(), style = view.getComputedStyle(port);
          if (p.width <= 0 || p.height <= 0 || style.visibility === "hidden" || style.display === "none") continue;
          const x = p.left + p.width / 2, y = p.top + p.height / 2;
          // An anchor clipped by a window's scrolling body or the bench is off-screen too.
          if (x < Math.max(0, r.left, box.left) || x > Math.min(view.innerWidth, r.right, box.right) || y < Math.max(0, r.top, box.top) || y > Math.min(view.innerHeight, r.bottom, box.bottom)) continue;
          let clipped = false;
          for (let parent = port.parentElement; parent && parent !== section; parent = parent.parentElement) {
            const css = view.getComputedStyle(parent), pr = parent.getBoundingClientRect();
            if ((/(auto|scroll|hidden|clip)/.test(css.overflowX) && (x < pr.left || x > pr.right)) || (/(auto|scroll|hidden|clip)/.test(css.overflowY) && (y < pr.top || y > pr.bottom))) { clipped = true; break; }
          }
          if (!clipped && !anchors.has(port.dataset.port!)) anchors.set(port.dataset.port!, { x: x - r.left, y: y - r.top, window: win.id });
        }
      });
      // The shelf is a bench-owned source surface, not a floating window.
      for (const port of root.querySelectorAll<HTMLElement>(".desk-source-shelf [data-port]")) {
        if (!port.getClientRects().length) continue;
        const p = port.getBoundingClientRect();
        const x = p.left + p.width / 2, y = p.top + p.height / 2;
        const group = port.closest(".desk-source-shelf-groups")!.getBoundingClientRect();
        if (x < Math.max(r.left, group.left) || x > Math.min(r.right, group.right) || y < Math.max(r.top, group.top) || y > Math.min(r.bottom, group.bottom)) continue;
        // Prefer the shelf while it is visible, so the cable follows the jack the viewer is using.
        anchors.set(port.dataset.port!, { x: x - r.left, y: y - r.top, window: "source-shelf" });
      }
      setSnapshot({ anchors, boxes, width: r.width, height: r.height });
    };
    const schedule = () => { if (frame === undefined) frame = view.requestAnimationFrame(measure); };
    invalidate.current = schedule;
    const resize = new ResizeObserver(schedule); resize.observe(root);
    const observeWindows = () => { for (const section of root.querySelectorAll(".desk-window")) resize.observe(section); };
    observeWindows();
    const mutation = new MutationObserver((records) => {
      const hasPorts = (n: Node) => n.nodeType === 1 && ((n as Element).matches("[data-port], .desk-window") || (n as Element).querySelector("[data-port]"));
      const relevant = records.some((r) => {
        const el = r.target as Element;
        if (el.closest?.(".desk-cables")) return false;
        if (r.type === "childList") return [...r.addedNodes, ...r.removedNodes].some(hasPorts);
        if (r.attributeName === "data-port" || el.matches?.(".desk-window, [data-port]")) return true;
        // Visibility changes on an ancestor of ports matter; meter bar styles and text updates do not.
        return r.attributeName !== "style" && !!el.querySelector?.("[data-port]");
      });
      if (relevant) { observeWindows(); schedule(); }
    });
    mutation.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-port", "hidden", "style", "class"] });
    root.addEventListener("scroll", schedule, true); view.addEventListener("resize", schedule);
    schedule();
    return () => { if (frame !== undefined) view.cancelAnimationFrame(frame); resize.disconnect(); mutation.disconnect(); root.removeEventListener("scroll", schedule, true); view.removeEventListener("resize", schedule); invalidate.current = () => undefined; };
  }, [bench]);
  useEffect(() => invalidate.current(), [song, windows, facts]);
  useEffect(() => {
    const root = bench.current;
    if (!root) return;
    const doc = root.ownerDocument;
    let pending: { key: string; from: Point; pointer: number; songId: string } | undefined;
    const portAt = (e: Event) => (e.target as Element)?.closest?.<HTMLElement>("[data-port]");
    const over = (e: PointerEvent) => { const key = portAt(e)?.dataset.port; if (key) setHovered(key); };
    const out = (e: PointerEvent) => { if (portAt(e)) setHovered(undefined); };
    const point = (e: PointerEvent) => { const r = root.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const down = (e: PointerEvent) => {
      const key = portAt(e)?.dataset.port;
      if (useWire.getState().on || e.button !== 0 || !key?.startsWith("source:") || current.current.mode === "off") return;
      e.preventDefault(); e.stopPropagation();
      pending = { key, from: point(e), pointer: e.pointerId, songId: current.current.song.id }; setDrag({ key, from: pending.from, to: pending.from });
    };
    const move = (e: PointerEvent) => { if (pending?.pointer === e.pointerId) setDrag({ key: pending.key, from: pending.from, to: point(e) }); };
    const up = (e: PointerEvent) => {
      if (!pending || pending.pointer !== e.pointerId) return;
      const key = pending.key, songId = pending.songId, from = pending.from; pending = undefined; setDrag(undefined);
      if (!cableDragged(from, point(e))) return;
      if (current.current.mode === "off" || current.current.song.id !== songId) return;
      const state = synthStore.getState(), song = state.song;
      const sources = [...cableSourceChoices(song).map((s) => s.source), ...song.surface.controls.filter((c) => c.type === "xy").map((c) => ({ kind: "control" as const, ref: c.id, axis: "y" as const }))];
      const source = sources.find((s) => sourceAnchor(s) === key);
      const end = (doc.elementFromPoint(e.clientX, e.clientY) as Element | null)?.closest<HTMLElement>("[data-port]")?.dataset.port;
      const entry = targetCatalog(song).find((t) => targetAnchor(song, t.target) === end);
      if (!source || !entry) { cableJourney(source ?? key, entry?.target ?? end ?? "Missing parameter port", false, "Drop on a parameter port that can take a cable."); state.setNotice("Drop on a parameter port that can take a cable."); return; }
      const result = addCable(song, source, entry);
      if (!result.commands) { cableJourney(source, entry.target, false, result.problem); state.setNotice(result.problem); return; }
      if (!state.edit("Connect cable", result.commands)) state.setNotice(synthStore.getState().error);
    };
    const cancel = () => { pending = undefined; setDrag(undefined); };
    const keydown = (e: KeyboardEvent) => { if (e.key === "Escape" && pending) { e.preventDefault(); e.stopPropagation(); cancel(); } };
    root.addEventListener("pointerover", over); root.addEventListener("pointerout", out); root.addEventListener("pointerdown", down, true);
    doc.addEventListener("pointermove", move); doc.addEventListener("pointerup", up); doc.addEventListener("pointercancel", cancel); doc.addEventListener("keydown", keydown, true);
    return () => { root.removeEventListener("pointerover", over); root.removeEventListener("pointerout", out); root.removeEventListener("pointerdown", down, true); doc.removeEventListener("pointermove", move); doc.removeEventListener("pointerup", up); doc.removeEventListener("pointercancel", cancel); doc.removeEventListener("keydown", keydown, true); };
  }, [bench]);
  const cable = song.connections.find((c) => c.id === open?.id);
  return <div className="desk-cables" style={{ zIndex: Math.max(0, ...windows.map((w) => w.z)) + 2 }}>
    <CableDrawing song={song} snapshot={snapshot} mode={mode} focused={focused} hovered={hovered} onHover={setHovered} onOpen={(c, p) => setOpen({ id: c.id, x: Math.max(0, Math.min(p.x, snapshot.width - 300)), y: Math.max(0, Math.min(p.y, snapshot.height - 370)) })} />
    {drag && mode !== "off" && <svg className="desk-cable-svg" width={snapshot.width} height={snapshot.height}><path className="desk-cable-path" style={{ color: "var(--cable-modulator)" }} d={cablePath(drag.from, drag.to)} /></svg>}
    {open && cable && mode !== "off" && <CablePopover song={song} cable={cable} x={open.x} y={open.y} close={close} />}
  </div>;
}
