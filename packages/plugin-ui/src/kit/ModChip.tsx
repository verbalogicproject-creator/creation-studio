import { useParam } from "./state.ts";
import { MOD_CHIP_MIME, useModulation, type ModSource } from "./modulation.ts";
import type { ParamBridge } from "../bridge.ts";
import { sagIds } from "./sag.ts";

/** Drag to a knob, or select with Enter/Space and press Enter on the destination knob. Escape cancels. */
export function ModChip({ bridge, source }: { bridge: ParamBridge; source: ModSource }) {
  const modulation = useModulation(), value = useParam(bridge, source.meter).applied;
  const selected = modulation?.selected === source.id;
  return <button type="button" className="pf-mod-chip" draggable={!!modulation}
    data-sag-id={sagIds.face("mod.source", bridge.address, source.id)}
    aria-label={`Modulate with ${source.label}`} aria-pressed={selected}
    title="Drag to a knob, or select then press Enter on a knob. Escape cancels."
    style={{ borderColor: source.color, color: source.color, outline: selected ? `2px solid ${source.color}` : undefined }}
    onClick={() => modulation?.select(selected ? undefined : source.id)}
    onKeyDown={(e) => { if (e.key === "Escape") modulation?.select(undefined); }}
    onDragStart={(e) => { e.dataTransfer.setData(MOD_CHIP_MIME, JSON.stringify({ address: bridge.address, source: source.id })); e.dataTransfer.effectAllowed = "copy"; modulation?.select(source.id); }}
    onDragEnd={() => modulation?.select(undefined)}>
    {source.label} <small aria-hidden="true">{value === undefined ? "—" : value.toFixed(2)}</small>
  </button>;
}
