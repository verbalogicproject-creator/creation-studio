import { sagIds } from "./sag.ts";
import { useEffect, useState } from "react";
import type { ParamBridge, PresetSummary } from "../bridge.ts";
import { stateProps, type ForcedState } from "./state.ts";

import { PresetList, PresetSave } from "./PresetList.tsx";

/** Legacy host adapters return void; the studio returns false when an A/B operation is refused. */
export async function checkAB(result: unknown): Promise<void> {
  if (await result === false) throw new Error("This preset could not be opened.");
}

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
  const [current, setCurrent] = useState<string>();
  const [panel, setPanel] = useState<"list" | "save">();
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState<Slot | undefined>(undefined);
  const [stored, setStored] = useState<readonly Slot[]>([]);
  const [fault, setFault] = useState<string | undefined>(error);
  useEffect(() => { setList(bridge.capabilities.presets ? bridge.presets.list() : []); setCurrent(undefined); setPanel(undefined); }, [bridge]);
  useEffect(() => setFault(error), [error]);
  const disabled = !bridge.capabilities.presets;
  const sp = stateProps("pf-presets", state, disabled, false);
  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try { await work(); setFault(undefined); }
    catch (e) { setFault(e instanceof Error ? e.message : "Could not update this preset. Try again."); }
    finally { setBusy(false); }
  };
  const apply = (id: string) => run(async () => {
    if (!await bridge.presets.apply(id)) throw new Error("This preset could not be opened.");
    setCurrent(id); setPanel(undefined);
  });
  const go = (dir: 1 | -1) => {
    if (!list.length) return;
    const index = list.findIndex((p) => p.id === current);
    const to = index < 0 ? (dir === 1 ? 0 : list.length - 1) : (index + dir + list.length) % list.length;
    return apply(list[to]!.id);
  };
  const pick = (to: Slot) => run(async () => {
    if (active === to) return;
    const s = [...stored];
    if (active) { await checkAB(bridge.presets.ab(active === "a" ? "store-a" : "store-b")); if (!s.includes(active)) s.push(active); }
    if (s.includes(to)) await checkAB(bridge.presets.ab(to === "a" ? "recall-a" : "recall-b"));
    else { await checkAB(bridge.presets.ab(to === "a" ? "store-a" : "store-b")); s.push(to); }
    setStored(s);
    setActive(to);
  });
  const name = list.find((p) => p.id === current)?.name ?? "Current settings";
  const off = disabled ? { "aria-disabled": true as const } : {};
  const key = (action: string, label: string, onClick: (() => void) | undefined, extra: Record<string, unknown> = {}, off2 = false) => (
    <button data-sag-id={action === "undo" ? sagIds.command("edit.undo") : action === "redo" ? sagIds.command("edit.redo") : sagIds.face(action, bridge.address)} type="button" className="pf-key" {...extra} {...(off2 ? { "aria-disabled": true } : {})} disabled={off2 || busy} onClick={off2 || busy ? undefined : onClick}>{label}</button>
  );
  return (
    <div className="pf-presets-wrap">
      <div {...sp} role="group" aria-label="Presets">
        {key("preset.previous", "Previous", () => { void go(-1); }, { "aria-label": "Previous preset" }, disabled || !list.length)}
        <button data-sag-id={sagIds.face("preset.list", bridge.address)} type="button" className="pf-well" aria-label={`Presets: ${name}`} aria-expanded={panel === "list"} aria-haspopup="dialog" disabled={disabled || busy} {...off} onClick={() => setPanel(panel === "list" ? undefined : "list")}>{name}</button>
        {key("preset.next", "Next", () => { void go(1); }, { "aria-label": "Next preset" }, disabled || !list.length)}
        {key("preset.save", "Save", () => setPanel("save"), { "aria-label": "Save as preset…", "aria-haspopup": "dialog" }, disabled || !bridge.presets.save)}
        <span className="pf-ab" role="group" aria-label="A and B">
          {key("preset.a", "A", () => { void pick("a"); }, { "aria-pressed": active === "a" }, disabled)}
          {key("preset.b", "B", () => { void pick("b"); }, { "aria-pressed": active === "b" }, disabled)}
          {key("preset.copy-a-to-b", "Copy A to B", () => { void run(async () => { await checkAB(bridge.presets.ab("copy-a-to-b")); setStored((s) => (s.includes("b") ? s : [...s, "b"])); }); }, {}, disabled || !stored.includes("a"))}
        </span>
        <span className="pf-history">
          {key("undo", "Undo", onUndo, {}, !canUndo || !onUndo)}
          {key("redo", "Redo", onRedo, {}, !canRedo || !onRedo)}
        </span>
      </div>
      {panel === "save" && <PresetSave busy={busy} onClose={() => setPanel(undefined)} onSave={(name, tags) => { void run(async () => {
        const saved = await bridge.presets.save!(name, tags);
        setList(bridge.presets.list()); setCurrent(saved.id); setPanel(undefined);
      }); }} />}
      {panel === "list" && <PresetList list={list} current={current} busy={busy} onClose={() => setPanel(undefined)} onApply={(id) => { void apply(id); }}
        onRename={bridge.presets.rename ? (id, name) => { void run(async () => { if (!await bridge.presets.rename!(id, name)) throw new Error("This preset could not be renamed."); setList(bridge.presets.list()); setPanel(undefined); }); } : undefined}
        onRemove={bridge.presets.remove ? (id) => { void run(async () => { if (!await bridge.presets.remove!(id)) throw new Error("This preset could not be deleted."); setList(bridge.presets.list()); if (current === id) setCurrent(undefined); }); } : undefined} />}
      {fault && (
        <div className="pf-error" role="alert">
          <span>{fault}</span>
          <button type="button" className="pf-key" onClick={() => { setFault(undefined); onKeep?.(); }}>Keep current settings</button>
        </div>
      )}
    </div>
  );
}
