import { useEffect, useRef } from "react";
import type { Connection, Song } from "@creation-studio/synth";
import { reachCap } from "../../pages/Synth/bay.ts";
import { synthStore, type SynthStore } from "../../pages/Synth/store.ts";
import { cableWords, editCable } from "./model.ts";

export function CablePopover({ song, cable, x, y, close, store = synthStore }: { song: Song; cable: Connection; x: number; y: number; close(): void; store?: SynthStore }) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const doc = panel.current!.ownerDocument, opener = doc.activeElement as HTMLElement | null;
    panel.current!.querySelector<HTMLElement>("input")?.focus();
    const outside = (e: PointerEvent) => { if (!panel.current?.contains(e.target as Node)) close(); };
    doc.addEventListener("pointerdown", outside);
    return () => { doc.removeEventListener("pointerdown", outside); if (opener?.isConnected) opener.focus(); };
  }, []);
  const numeric = (key: "depth" | "min" | "max" | "smoothMs", label: string, lo?: number, hi?: number, scale = 1) => <label>{label}<input key={`${cable.id}-${key}-${cable[key]}`} type="number" min={lo} max={hi} step="any" defaultValue={cable[key] * scale} onBlur={(e) => {
    const value = e.currentTarget.valueAsNumber / scale;
    if (!Number.isFinite(value) || value === cable[key]) return;
    if (!e.currentTarget.checkValidity()) { e.currentTarget.value = String(cable[key] * scale); return; }
    if (!editCable(store, cable.id, { [key]: value })) e.currentTarget.value = String(cable[key] * scale);
  }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} /></label>;
  return <div ref={panel} className="desk-cable-popover" role="dialog" aria-label="Edit cable" style={{ left: x, top: y }} onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") close(); }}>
    <header><strong>{cableWords(song, cable)}</strong><button type="button" onClick={close} aria-label="Close cable">×</button></header>
    {numeric("depth", "Depth (%)", 0, 100, 100)}
    <div className="desk-cable-reach">{numeric("min", "Reach min")}{numeric("max", "Reach max")}</div>
    {reachCap(song, cable.target) !== undefined && <small>Reach is capped on returns and master.</small>}
    <label>Mode<select value={cable.mode} onChange={(e) => editCable(store, cable.id, { mode: e.target.value as "add" | "set" })}><option value="add">Adds to knob</option><option value="set">Sets value</option></select></label>
    <label><input type="checkbox" checked={cable.invert} onChange={(e) => editCable(store, cable.id, { invert: e.target.checked })} />Invert</label>
    {numeric("smoothMs", "Smoothing (ms)", 0, 5000)}
    <label><input type="checkbox" checked={cable.on} onChange={(e) => editCable(store, cable.id, { on: e.target.checked })} />On</label>
    <button type="button" onClick={() => { if (editCable(store, cable.id, "delete")) close(); }}>Delete cable</button>
  </div>;
}
