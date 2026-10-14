import { useModulation } from "./modulation.ts";
import { startDrag, stepParam, type Drag } from "./gestures.ts";
import { rangeOf } from "./values.ts";
import { parameterAttributes } from "./sag.ts";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { ParamBridge } from "../bridge.ts";
import { portAnchor } from "../bridge.ts";

/** Face-owned presentation, bridge-owned actions. Works in the opener's document, including detached faces. */
export function ParamMenu({ bridge, param, children }: { bridge: ParamBridge; param: string; children: ReactNode }) {
  const modulation = useModulation();
  const available = !!bridge.menu || !!modulation?.accepts(param);
  const [, redraw] = useState(0);
  useEffect(() => bridge.subscribe((params) => { if (params.includes(param)) redraw((v) => v + 1); }), [bridge, param]);
  const cc = bridge.get(param).midiCC;
  const [at, setAt] = useState<{ x: number; y: number; opener: HTMLElement }>();
  return <div data-param-port={portAnchor(bridge.address, param)} style={{ display: "contents" }} onContextMenu={(e) => {
    if (!available) return;
    e.preventDefault(); e.stopPropagation();
    setAt({ x: e.clientX, y: e.clientY, opener: e.target as HTMLElement });
  }} onKeyDownCapture={(e) => {
    if (!available || e.key !== "F10" || !e.shiftKey) return;
    e.preventDefault(); e.stopPropagation();
    const opener = e.target as HTMLElement, r = opener.getBoundingClientRect();
    setAt({ x: r.left, y: r.bottom, opener });
  }}>{children}{cc !== undefined && <small className="pf-midi-badge" aria-label={`Mapped to MIDI CC ${cc}`}>CC {cc}</small>}{at && available && createPortal(<Menu bridge={bridge} param={param} at={at} close={() => setAt(undefined)} />, at.opener.ownerDocument.body)}</div>;
}

function Menu({ bridge, param, at, close }: { bridge: ParamBridge; param: string; at: { x: number; y: number; opener: HTMLElement }; close(): void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const items = bridge.menu?.items(param) ?? [];
  const modulation = useModulation();
  useEffect(() => {
    const doc = at.opener.ownerDocument;
    ref.current?.querySelector<HTMLElement>("button:not([disabled]), summary, input")?.focus();
    const outside = (e: PointerEvent) => { if (e.target instanceof doc.defaultView!.Node && !ref.current?.contains(e.target as Node)) close(); };
    doc.addEventListener("pointerdown", outside);
    return () => { doc.removeEventListener("pointerdown", outside); // Give focus back to the control itself: the right-clicked element can be an unfocusable SVG part, and a desk with no
      // focus inside it ignores Ctrl+Z.
      const control = at.opener.closest<HTMLElement>('[role="slider"], [role="radio"], [role="switch"], button, [tabindex]') ?? at.opener.closest<HTMLElement>("[data-param]")?.querySelector<HTMLElement>('[role="slider"], [role="radio"], [role="switch"], button, [tabindex]');
      if (control?.isConnected) control.focus(); };
  }, [at]);
  const view = at.opener.ownerDocument.defaultView!;
  return <div ref={ref} role="menu" aria-label={`${param} actions`} className="pf pf-menu" style={{ left: Math.max(0, Math.min(at.x, view.innerWidth - 280)), top: Math.max(0, Math.min(at.y, view.innerHeight - 440)) }} onPointerDown={(e) => e.stopPropagation()} onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }} onKeyDown={(e) => {
    e.stopPropagation();
    if (e.key === "Escape" || e.key === "Tab") { close(); return; }
    const buttons = Array.from(ref.current!.querySelectorAll<HTMLElement>("button:not([disabled]), summary, input")).filter((el) => el.getClientRects().length > 0);
    const i = buttons.indexOf(e.target as HTMLElement);
    if (["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) {
      e.preventDefault(); buttons[e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1 : (i + (e.key === "ArrowUp" ? -1 : 1) + buttons.length) % buttons.length]?.focus();
    }
  }}>
    {modulation?.accepts(param) && <details className="pf-mod-submenu"><summary role="menuitem">Modulate with…</summary>
      <div role="group" aria-label="Modulation sources">{modulation.sources.map((source) => <button type="button" role="menuitem" key={source.id} style={{ color: source.color }} onClick={async () => {
        if (await modulation.add(source.id, param)) close(); else setProblem("All 16 routes are in use. Remove a route in Matrix first.");
      }}>{source.label}</button>)}</div>
      {modulation.routes(param).map((route) => <div role="group" aria-label={`Route ${route.slot} from ${route.source.label}`} key={route.slot}>
        <span>{route.source.label}</span><RouteAmount bridge={bridge} param={route.depthParam} />
        <button type="button" role="menuitem" onClick={() => void bridge.set(route.bipolarParam, route.bipolar ? 0 : 1)}>{route.bipolar ? "Bipolar" : "Unipolar"}</button>
        <button type="button" role="menuitem" onClick={async () => { await route.remove(); close(); }}>Remove route {route.slot}</button>
      </div>)}
    </details>}
    {items.map((item, i) => <div key={item.id}>
      {item.group && item.group !== items[i - 1]?.group && <div className="pf-menu-group">{item.group}</div>}
      <button type="button" role="menuitem" data-sag-id={item.id.startsWith("midi:") ? `c:midi.${item.id.slice(5)}:${encodeURIComponent(`${bridge.address}#${param}`)}` : undefined} disabled={item.disabled || busy} title={item.hint} className="pf-menu-item" onClick={async () => {
        setBusy(true);
        try { const result = await bridge.menu!.run(param, item.id); if (result === true) close(); else setProblem(result === false ? "This action was refused. The target or source may have changed." : result.problem); }
        catch (e) { setProblem(e instanceof Error ? e.message : String(e)); }
        finally { setBusy(false); }
      }}>{item.label}</button>
    </div>)}
    {problem && <p role="alert" className="pf-menu-problem">{problem}</p>}
  </div>;
}

function RouteAmount({ bridge, param }: { bridge: ParamBridge; param: string }) {
  const drag = useRef<Drag | undefined>(undefined), last = useRef(0);
  useEffect(() => () => drag.current?.cancel(), [bridge, param]);
  const spec = bridge.spec.params.find((p) => p.name === param)!;
  const value = bridge.get(param).gesture ?? bridge.get(param).base;
  return <input {...parameterAttributes(bridge.address, param)} type="range" min={-1} max={1} step={.01} value={value} aria-label={`${param} amount ${Math.round(value * 100)} percent`}
    onPointerDown={(e) => { last.current = e.clientX; drag.current = startDrag(bridge, param, rangeOf(spec)); e.currentTarget.setPointerCapture?.(e.pointerId); }}
    onPointerMove={(e) => { if (drag.current) { drag.current.move(e.clientX - last.current); last.current = e.clientX; } }}
    onPointerUp={() => { const d = drag.current; drag.current = undefined; void d?.end(); }}
    onPointerCancel={() => { drag.current?.cancel(); drag.current = undefined; }}
    onChange={() => {}}
    onKeyDown={(e) => {
      if (e.key === "Escape") { drag.current?.cancel(); drag.current = undefined; }
      const direction = ["ArrowUp", "ArrowRight"].includes(e.key) ? 1 : ["ArrowDown", "ArrowLeft"].includes(e.key) ? -1 : 0;
      if (direction) { e.preventDefault(); e.stopPropagation(); void stepParam(bridge, param, rangeOf(spec), direction, e.shiftKey); }
    }} />;
}
