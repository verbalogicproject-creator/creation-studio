import { useEffect, useState } from "react";
import type { ParamBridge, PresetSummary } from "../bridge.ts";
import { stateProps, type ForcedState } from "./state.ts";

type Slot = "a" | "b";

/**
 * The name strip's preset parts: the well with previous and next, A and B, Copy A to B, Undo and Redo. The error line sits
 * under the strip in the fault colour with "Keep current settings". Presets come from the bridge; undo and redo are the
 * host's (props), so a strip without them shows the keys disabled.
 */
export function PresetStrip({ bridge, state, error, onKeep, onUndo, onRedo, canUndo = false, canRedo = false }: {
  bridge: ParamBridge; state?: ForcedState; error?: string; onKeep?: () => void; onUndo?: () => void; onRedo?: () => void; canUndo?: boolean; canRedo?: boolean;
}) {
  const [list, setList] = useState<PresetSummary[]>(() => (bridge.capabilities.presets ? bridge.presets.list() : []));
  const [current, setCurrent] = useState<number>(-1);
  const [active, setActive] = useState<Slot | undefined>(undefined);
  const [stored, setStored] = useState<readonly Slot[]>([]);
  const [fault, setFault] = useState<string | undefined>(error);
  useEffect(() => { setList(bridge.capabilities.presets ? bridge.presets.list() : []); setCurrent(-1); }, [bridge]);
  useEffect(() => setFault(error), [error]);
  const disabled = !bridge.capabilities.presets;
  const sp = stateProps("pf-presets", state, disabled, false);
  const go = async (dir: 1 | -1) => {
    if (!list.length) return;
    const to = current < 0 ? (dir === 1 ? 0 : list.length - 1) : (current + dir + list.length) % list.length;
    const ok = await bridge.presets.apply(list[to]!.id);
    if (ok === false) setFault("This preset could not be opened."); else { setCurrent(to); setFault(undefined); }
  };
  const pick = (to: Slot) => {
    if (active === to) return;
    const s = [...stored];
    if (active) { bridge.presets.ab(active === "a" ? "store-a" : "store-b"); if (!s.includes(active)) s.push(active); }
    if (s.includes(to)) bridge.presets.ab(to === "a" ? "recall-a" : "recall-b");
    else { bridge.presets.ab(to === "a" ? "store-a" : "store-b"); s.push(to); }
    setStored(s);
    setActive(to);
  };
  const name = current >= 0 ? list[current]!.name : "Current settings";
  const off = disabled ? { "aria-disabled": true as const } : {};
  const key = (label: string, onClick: (() => void) | undefined, extra: Record<string, unknown> = {}, off2 = false) => (
    <button type="button" className="pf-key" {...extra} {...(off2 ? { "aria-disabled": true } : {})} onClick={off2 ? undefined : onClick}>{label}</button>
  );
  return (
    <div className="pf-presets-wrap">
      <div {...sp} role="group" aria-label="Presets">
        {key("Previous", () => { void go(-1); }, { "aria-label": "Previous preset" }, disabled || !list.length)}
        <span className="pf-well" role="status" aria-live="polite" {...off}>{name}</span>
        {key("Next", () => { void go(1); }, { "aria-label": "Next preset" }, disabled || !list.length)}
        <span className="pf-ab" role="group" aria-label="A and B">
          {key("A", () => pick("a"), { "aria-pressed": active === "a" }, disabled)}
          {key("B", () => pick("b"), { "aria-pressed": active === "b" }, disabled)}
          {key("Copy A to B", () => { bridge.presets.ab("copy-a-to-b"); setStored((s) => (s.includes("b") ? s : [...s, "b"])); }, {}, disabled || !stored.includes("a"))}
        </span>
        <span className="pf-history">
          {key("Undo", onUndo, {}, !canUndo || !onUndo)}
          {key("Redo", onRedo, {}, !canRedo || !onRedo)}
        </span>
      </div>
      {fault && (
        <div className="pf-error" role="alert">
          <span>{fault}</span>
          <button type="button" className="pf-key" onClick={() => { setFault(undefined); onKeep?.(); }}>Keep current settings</button>
        </div>
      )}
    </div>
  );
}
