import { sagIds } from "../sag/ids.ts";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { type ConnectionTarget } from "@creation-studio/synth";
import { synthStore, useSynth } from "../../pages/Synth/store.ts";
import { useModules } from "../../pages/Synth/modules.ts";
import { isMarked, isLegalTarget, setWiring, storedMarks, toggleMark, useWire } from "../../pages/Synth/wire.ts";
import { sourceName, targetCatalog } from "../../pages/Synth/bay.ts";
import { useWorkspace, workspaceStore } from "../workspace.ts";
import { targetAnchor } from "./anchors.ts";
import { cableDragged, cablePath, type Point } from "./geometry.ts";
import { connectEnds, focusedChannel, newModulator, pickedAnchor, portEnd, portLegality, submit, type PickedEnd, type PortRole } from "./wiring.ts";
import { SourceShelf } from "./SourceShelf.tsx";

/** The control may own its jack, contain it, or share a ParamMenu wrapper with it. */
export function parameterPort(element: Element | null): HTMLElement | null {
  const direct = element?.closest<HTMLElement>("[data-port]");
  if (direct) return direct;
  const control = element?.closest<HTMLElement>("[data-param-port], [data-param], .cs-wire[data-wire]");
  return control?.querySelector<HTMLElement>("[data-port]") ?? null;
}
const swallow = (e: Event) => { e.preventDefault(); e.stopPropagation(); };
const controlKeys = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown", "Delete", "Backspace", " "]);

/** Desktop-only capture boundary. The phone's WireHost never mounts here. Marks also show with wiring off. */
export function WiringMode({ bench }: { bench: RefObject<HTMLDivElement | null> }) {
  const song = useSynth((s) => s.song), on = useWire((s) => s.on);
  const marks = useWire((s) => s.marks[song.id] ?? storedMarks(song.id));
  const facts = useModules((s) => s.facts);
  const windows = useWorkspace((s) => s.windows), focused = useWorkspace((s) => s.focused);
  const [picked, setPicked] = useState<PickedEnd>();
  const [drag, setDrag] = useState<{ from: Point; to: Point }>();
  const [menu, setMenu] = useState<{ x: number; y: number; target: ConnectionTarget }>();
  const now = useRef({ song, picked }); now.current = { song, picked };
  const choose = useCallback((key: string, role?: PortRole) => {
    const song = synthStore.getState().song, previous = now.current.picked;
    const end = portEnd(song, key, previous, role);
    const legal = portLegality(song, key, previous, "This parameter", role);
    if (!end || !legal.legal) { synthStore.getState().setNotice(legal.reason); return; }
    if (!previous) { now.current.picked = end; setPicked(end); }
    else if (connectEnds(synthStore, previous, end)) { now.current.picked = undefined; setPicked(undefined); }
  }, []);
  const clearPick = useCallback(() => { now.current.picked = undefined; setPicked(undefined); setDrag(undefined); }, []);
  useEffect(() => { clearPick(); setMenu(undefined); }, [song.id, on, clearPick]);
  useEffect(() => {
    if (picked && !portEnd(song, pickedAnchor(song, picked) ?? "")) clearPick();
  }, [song, facts, picked, clearPick]);
  useEffect(() => () => setWiring(false), []);

  // Keep DOM attributes in this adapter: song models, legality, and gesture decisions stay DOM-free.
  useEffect(() => {
    const root = bench.current;
    if (!root) return;
    const view = root.ownerDocument.defaultView!;
    const saved = new Map<HTMLElement, Map<string, string | null>>();
    const attr = (el: HTMLElement, key: string, value: string | undefined) => {
      let originals = saved.get(el);
      if (!originals) { originals = new Map(); saved.set(el, originals); }
      if (!originals.has(key)) originals.set(key, el.getAttribute(key));
      if (value === undefined) el.removeAttribute(key); else if (el.getAttribute(key) !== value) el.setAttribute(key, value);
    };
    const annotate = () => {
      // Legacy panel controls have a Wire target but no address anchor. Expose the control's actual box, not display:contents.
      for (const wrapper of root.querySelectorAll<HTMLElement>(".cs-wire[data-wire]")) {
        const control = wrapper.querySelector<HTMLElement>('[role="slider"], [role="switch"], [role="radiogroup"], button, input') ?? wrapper.firstElementChild as HTMLElement | null;
        if (!control || wrapper.querySelector("[data-port]")) continue;
        try { const key = targetAnchor(song, JSON.parse(wrapper.dataset.wire!) as ConnectionTarget); if (key) { attr(control, "data-port", key); attr(control, "data-port-role", "target"); if (key.includes("#") && !key.includes("/strip#")) { const at = key.indexOf("#"); attr(control, "data-sag-id", sagIds.parameter(key.slice(0, at), key.slice(at + 1))); } else if (key.startsWith("source:")) attr(control, "data-sag-id", sagIds.source(key)); } } catch { /* Ignore a stale wrapper. */ }
      }
      const entries = targetCatalog(song);
      for (const port of root.querySelectorAll<HTMLElement>("[data-port]")) {
        const key = port.dataset.port!, entry = entries.find((e) => targetAnchor(song, e.target) === key);
        const label = entry ? `${entry.group}, ${entry.label.replace(/\u00b7/g, ",")}` : port.closest<HTMLElement>("[data-param]")?.dataset.param ?? key.split("#").at(-1) ?? "This parameter";
        const legality = portLegality(song, key, picked, label, port.dataset.portRole as PortRole | undefined);
        attr(port, "data-wire-legal", on ? String(legality.legal) : undefined);
        attr(port, "data-wire-picked", on && picked && pickedAnchor(song, picked) === key ? "true" : undefined);
        attr(port, "data-wire-marked", entry && isMarked(song, entry.target) ? "true" : undefined);
        if (on) {
          const end = portEnd(song, key, undefined, port.dataset.portRole as PortRole | undefined);
          attr(port, "title", legality.reason?.replace(/\u00b7/g, ",") ?? (end?.kind === "source" ? sourceName(song, end.source).replace(/\u00b7/g, ",") : label));
          attr(port, "data-hint", legality.reason?.replace(/\u00b7/g, ",") ?? "Pick this end for a cable");
          attr(port, "tabindex", legality.legal ? "0" : "-1");
          attr(port, "aria-hidden", undefined);
          attr(port, "aria-label", port.title);
          attr(port, "aria-disabled", String(!legality.legal));
          if (port.tagName === "SPAN") attr(port, "role", "button");
        }
      }
    };
    let frame: number | undefined;
    const schedule = () => { if (frame === undefined) frame = view.requestAnimationFrame(() => { frame = undefined; annotate(); }); };
    annotate();
    const observer = new MutationObserver(schedule);
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-port", "data-wire"] });
    return () => {
      observer.disconnect(); if (frame !== undefined) view.cancelAnimationFrame(frame);
      for (const [el, attrs] of saved) for (const [key, value] of attrs) { if (value === null) el.removeAttribute(key); else el.setAttribute(key, value); }
    };
  }, [bench, song, on, picked, marks, facts]);

  useEffect(() => {
    const root = bench.current;
    if (!root) return;
    const doc = root.ownerDocument;
    let pending: { key: string; from: Point; pointer: number; songId: string; end?: PickedEnd; moved: boolean } | undefined;
    let suppressClick: { key: string; until: number } | undefined;
    const active = () => useWire.getState().on;
    const portAt = (e: Event) => parameterPort(e.target as Element | null);
    const point = (e: PointerEvent) => { const r = root.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const cancel = () => { pending = undefined; suppressClick = undefined; setDrag(undefined); };
    const down = (e: PointerEvent) => {
      if (!active() || e.button !== 0) return;
      const port = portAt(e);
      if (!port) return;
      swallow(e);
      const key = port.dataset.port!, song = synthStore.getState().song;
      const role = port.dataset.portRole as PortRole | undefined;
      const legal = portLegality(song, key, undefined, "This parameter", role);
      if (!legal.legal) { synthStore.getState().setNotice(port.title || legal.reason); return; }
      // A wiring gesture focuses its owning window without starting that window's controls.
      const sections = [...root.children].filter((el) => el.classList.contains("desk-window"));
      const section = port.closest(".desk-window"), index = section ? sections.indexOf(section) : -1;
      const win = workspaceStore.getState().windows[index]; if (win) workspaceStore.getState().focus(win.id);
      port.focus({ preventScroll: true });
      pending = { key, from: point(e), pointer: e.pointerId, songId: song.id, end: portEnd(song, key, undefined, role), moved: false };
    };
    const move = (e: PointerEvent) => {
      if (!pending || pending.pointer !== e.pointerId) return;
      if (!active() || synthStore.getState().song.id !== pending.songId) { cancel(); return; }
      swallow(e);
      const to = point(e);
      if (!pending.moved && cableDragged(pending.from, to)) {
        pending.moved = true;
        now.current.picked = pending.end; setPicked(pending.end);
      }
      if (pending.moved) setDrag({ from: pending.from, to });
    };
    const up = (e: PointerEvent) => {
      if (!pending || pending.pointer !== e.pointerId) return;
      const start = pending; pending = undefined; setDrag(undefined);
      if (!active() || synthStore.getState().song.id !== start.songId) return;
      swallow(e);
      if (!start.moved && !cableDragged(start.from, point(e))) {
        suppressClick = { key: start.key, until: Date.now() + 500 };
        choose(start.key, start.end?.kind);
        return;
      }
      const end = parameterPort(doc.elementFromPoint(e.clientX, e.clientY));
      suppressClick = end?.dataset.port ? { key: end.dataset.port, until: Date.now() + 500 } : undefined;
      if (end?.dataset.port && start.end) {
        const role = end.dataset.portRole as PortRole | undefined;
        const other = portEnd(synthStore.getState().song, end.dataset.port, start.end, role);
        if (other && connectEnds(synthStore, start.end, other)) clearPick();
        else synthStore.getState().setNotice(portLegality(synthStore.getState().song, end.dataset.port, start.end, end.title, role).reason);
      } else synthStore.getState().setNotice("Drop on a source jack or a parameter port.");
    };
    const click = (e: MouseEvent) => {
      if (!active()) return;
      const port = portAt(e); if (!port) return;
      swallow(e);
      if (suppressClick && suppressClick.key === port.dataset.port && Date.now() < suppressClick.until) { suppressClick = undefined; return; }
      suppressClick = undefined;
      choose(port.dataset.port!, port.dataset.portRole as PortRole | undefined);
    };
    const block = (e: Event) => { if (active() && portAt(e)) swallow(e); };
    const key = (e: KeyboardEvent) => {
      if (!active() || e.isComposing || (e.target as Element)?.closest('[role="menu"], [role="dialog"]')) return;
      if (e.key === "Escape") {
        swallow(e); cancel();
        if (now.current.picked) clearPick(); else setWiring(false);
        return;
      }
      if (e.key.toLowerCase() === "w" && !e.ctrlKey && !e.metaKey && !e.altKey && !(e.target as Element)?.closest("input, textarea, [contenteditable]")) {
        swallow(e); if (!e.repeat) { cancel(); clearPick(); setWiring(false); } return;
      }
      if (e.key === "Tab") {
        const ports = [...root.querySelectorAll<HTMLElement>('[data-port][data-wire-legal="true"]')].filter((p) => p.getClientRects().length > 0 && doc.defaultView!.getComputedStyle(p).visibility !== "hidden" && !p.closest("[hidden], .is-detached"));
        if (!ports.length) return;
        swallow(e);
        const at = ports.indexOf(doc.activeElement as HTMLElement);
        ports[at < 0 ? (e.shiftKey ? ports.length - 1 : 0) : (at + (e.shiftKey ? -1 : 1) + ports.length) % ports.length]?.focus({ preventScroll: true });
        return;
      }
      const port = portAt(e);
      if (!port) return;
      if (e.key === "Enter") { swallow(e); if (!e.repeat) choose(port.dataset.port!, port.dataset.portRole as PortRole | undefined); }
      else if (controlKeys.has(e.key)) swallow(e);
    };
    const context = (e: MouseEvent) => {
      const port = portAt(e); if (!port || port.closest("[data-param-port]")) return;
      const entry = targetCatalog(synthStore.getState().song).find((t) => targetAnchor(synthStore.getState().song, t.target) === port.dataset.port);
      if (!entry || !isLegalTarget(synthStore.getState().song, entry.target)) return;
      swallow(e); const r = root.getBoundingClientRect(); setMenu({ target: entry.target, x: Math.max(0, Math.min(e.clientX - r.left, r.width - 190)), y: Math.max(0, Math.min(e.clientY - r.top, r.height - 64)) });
    };
    const outside = (e: PointerEvent) => { if (!(e.target as Element)?.closest(".desk-port-menu")) setMenu(undefined); };
    root.addEventListener("pointerdown", down, true); root.addEventListener("click", click, true); root.addEventListener("keydown", key, true); root.addEventListener("contextmenu", context, true);
    const blocked = ["mousedown", "mouseup", "touchstart", "touchmove", "touchend", "dblclick", "wheel", "beforeinput", "input", "change"];
    for (const type of blocked) root.addEventListener(type, block, { capture: true, passive: false });
    doc.addEventListener("pointermove", move, true); doc.addEventListener("pointerup", up, true); doc.addEventListener("pointercancel", cancel, true); doc.addEventListener("pointerdown", outside, true);
    const unsubscribe = useWire.subscribe((s) => { if (!s.on) cancel(); });
    return () => {
      unsubscribe(); root.removeEventListener("pointerdown", down, true); root.removeEventListener("click", click, true); root.removeEventListener("keydown", key, true); root.removeEventListener("contextmenu", context, true);
      for (const type of blocked) root.removeEventListener(type, block, true);
      doc.removeEventListener("pointermove", move, true); doc.removeEventListener("pointerup", up, true); doc.removeEventListener("pointercancel", cancel, true); doc.removeEventListener("pointerdown", outside, true);
    };
  }, [bench, choose, clearPick]);

  const zIndex = Math.max(0, ...windows.map((w) => w.z)) + 3;
  return <>
    {on && <SourceShelf song={song} channel={focusedChannel(song, windows, focused)} zIndex={zIndex} onNew={(kind) => {
      const song = synthStore.getState().song, current = now.current.picked;
      const result = newModulator(song, focusedChannel(song, windows, focused), kind, current);
      if (submit(synthStore, result, current?.kind === "target" ? `New ${kind} and cable` : `New ${kind}`)) {
        if (current?.kind === "target") clearPick();
        else if (result.source) { const end: PickedEnd = { kind: "source", source: result.source }; now.current.picked = end; setPicked(end); }
      }
    }} />}
    {on && drag && <svg className="desk-wire-drag" style={{ zIndex }} aria-hidden="true"><path className="desk-cable-path" style={{ color: "var(--cable-modulator)" }} d={cablePath(drag.from, drag.to)} /></svg>}
    {menu && <div className="desk-port-menu" role="menu" aria-label="Parameter actions" style={{ left: menu.x, top: menu.y, zIndex }} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") setMenu(undefined); }}>
      <button type="button" role="menuitem" autoFocus onClick={() => { toggleMark(synthStore.getState().song, menu.target); setMenu(undefined); }}>{isMarked(song, menu.target) ? "Unmark" : "Mark for connection"}</button>
    </div>}
  </>;
}
