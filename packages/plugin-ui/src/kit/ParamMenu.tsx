import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { ParamBridge } from "../bridge.ts";
import { portAnchor } from "../bridge.ts";

/** Face-owned presentation, bridge-owned actions. Works in the opener's document, including detached faces. */
export function ParamMenu({ bridge, param, children }: { bridge: ParamBridge; param: string; children: ReactNode }) {
  const [, redraw] = useState(0);
  useEffect(() => bridge.subscribe((params) => { if (params.includes(param)) redraw((v) => v + 1); }), [bridge, param]);
  const cc = bridge.get(param).midiCC;
  const [at, setAt] = useState<{ x: number; y: number; opener: HTMLElement }>();
  return <div data-param-port={portAnchor(bridge.address, param)} style={{ display: "contents" }} onContextMenu={(e) => {
    if (!bridge.menu) return;
    e.preventDefault(); e.stopPropagation();
    setAt({ x: e.clientX, y: e.clientY, opener: e.target as HTMLElement });
  }} onKeyDownCapture={(e) => {
    if (!bridge.menu || e.key !== "F10" || !e.shiftKey) return;
    e.preventDefault(); e.stopPropagation();
    const opener = e.target as HTMLElement, r = opener.getBoundingClientRect();
    setAt({ x: r.left, y: r.bottom, opener });
  }}>{children}{cc !== undefined && <small className="pf-midi-badge" aria-label={`Mapped to MIDI CC ${cc}`}>CC {cc}</small>}{at && bridge.menu && createPortal(<Menu bridge={bridge} param={param} at={at} close={() => setAt(undefined)} />, at.opener.ownerDocument.body)}</div>;
}

function Menu({ bridge, param, at, close }: { bridge: ParamBridge; param: string; at: { x: number; y: number; opener: HTMLElement }; close(): void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const items = bridge.menu!.items(param);
  useEffect(() => {
    const doc = at.opener.ownerDocument;
    ref.current?.querySelector<HTMLElement>("button:not([disabled])")?.focus();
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
    const buttons = Array.from(ref.current!.querySelectorAll<HTMLButtonElement>("button:not([disabled])"));
    const i = buttons.indexOf(e.target as HTMLButtonElement);
    if (["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) {
      e.preventDefault(); buttons[e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1 : (i + (e.key === "ArrowUp" ? -1 : 1) + buttons.length) % buttons.length]?.focus();
    }
  }}>
    {items.map((item, i) => <div key={item.id}>
      {item.group && item.group !== items[i - 1]?.group && <div className="pf-menu-group">{item.group}</div>}
      <button type="button" role="menuitem" disabled={item.disabled || busy} title={item.hint} className="pf-menu-item" onClick={async () => {
        setBusy(true);
        try { const result = await bridge.menu!.run(param, item.id); if (result === true) close(); else setProblem(result === false ? "This action was refused. The target or source may have changed." : result.problem); }
        catch (e) { setProblem(e instanceof Error ? e.message : String(e)); }
        finally { setBusy(false); }
      }}>{item.label}</button>
    </div>)}
    {problem && <p role="alert" className="pf-menu-problem">{problem}</p>}
  </div>;
}
