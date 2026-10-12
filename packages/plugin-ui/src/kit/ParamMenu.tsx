import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { ParamBridge } from "../bridge.ts";

/** Face-owned presentation, bridge-owned actions. Works in the opener's document, including detached faces. */
export function ParamMenu({ bridge, param, children }: { bridge: ParamBridge; param: string; children: ReactNode }) {
  const [at, setAt] = useState<{ x: number; y: number; opener: HTMLElement }>();
  return <div style={{ display: "contents" }} onContextMenu={(e) => {
    if (!bridge.menu) return;
    e.preventDefault(); e.stopPropagation();
    setAt({ x: e.clientX, y: e.clientY, opener: e.target as HTMLElement });
  }} onKeyDownCapture={(e) => {
    if (!bridge.menu || e.key !== "F10" || !e.shiftKey) return;
    e.preventDefault(); e.stopPropagation();
    const opener = e.target as HTMLElement, r = opener.getBoundingClientRect();
    setAt({ x: r.left, y: r.bottom, opener });
  }}>{children}{at && bridge.menu && createPortal(<Menu bridge={bridge} param={param} at={at} close={() => setAt(undefined)} />, at.opener.ownerDocument.body)}</div>;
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
    return () => { doc.removeEventListener("pointerdown", outside); if (at.opener.isConnected) at.opener.focus(); };
  }, [at]);
  const view = at.opener.ownerDocument.defaultView!;
  return <div className="pf" ref={ref} role="menu" aria-label={`${param} actions`} style={{ position: "fixed", left: Math.max(0, Math.min(at.x, view.innerWidth - 280)), top: Math.max(0, Math.min(at.y, view.innerHeight - 440)), width: 270, maxHeight: "min(420px, 90vh)", overflowY: "auto", padding: 8, background: "#252a2b", color: "#f1eee5", border: "1px solid #81958b", borderRadius: 4, boxShadow: "0 6px 24px #0008", zIndex: 100000 }} onPointerDown={(e) => e.stopPropagation()} onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }} onKeyDown={(e) => {
    e.stopPropagation();
    if (e.key === "Escape" || e.key === "Tab") { close(); return; }
    const buttons = Array.from(ref.current!.querySelectorAll<HTMLButtonElement>("button:not([disabled])"));
    const i = buttons.indexOf(e.target as HTMLButtonElement);
    if (["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) {
      e.preventDefault(); buttons[e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1 : (i + (e.key === "ArrowUp" ? -1 : 1) + buttons.length) % buttons.length]?.focus();
    }
  }}>
    {items.map((item, i) => <div key={item.id}>
      {item.group && item.group !== items[i - 1]?.group && <div style={{ padding: "8px 6px", fontWeight: 600 }}>{item.group}</div>}
      <button type="button" role="menuitem" disabled={item.disabled || busy} title={item.hint} style={{ display: "block", width: "100%", textAlign: "left", padding: "7px 8px", color: item.disabled ? "#a3a9a5" : "#f1eee5", background: "#333a38", border: 0, marginBottom: 2 }} onClick={async () => {
        setBusy(true);
        try { if (await bridge.menu!.run(param, item.id)) close(); else setProblem("This action was refused. The target or source may have changed."); }
        catch (e) { setProblem(e instanceof Error ? e.message : String(e)); }
        finally { setBusy(false); }
      }}>{item.label}</button>
    </div>)}
    {problem && <p role="alert">{problem}</p>}
  </div>;
}
