// Which parameters of each effect the Lite screens show, under which labels. Like layouts.ts, the
// list is joined to the module's descriptor (labels, ranges, tapers come from there). A meter
// (`reduction`, type hbargraph) is never a knob: it has its own readout place. `bpm` (delay) is
// written by the host and `wet` (reverb) is 1 on a return bus, so neither is offered.
import type { ControlModel, Item } from "./layouts.ts";
import { controlFor } from "./layouts.ts";
import type { ModuleFacts } from "./modules.ts";

// The item lists live in @creation-studio/plugin-ui/layouts (DK1e); re-exported here.
export * from "@creation-studio/plugin-ui/layouts/effects";

/** Controls for the items the module really has (a parameter the descriptor lacks is skipped, never made up). */
export function controlsFor(facts: ModuleFacts | undefined, items: Item[]): ControlModel[] {
  if (facts === undefined) return [];
  const out: ControlModel[] = [];
  for (const item of items) {
    const p = facts.parameters.find((x) => x.name === item.param && x.type === "slider");
    if (p !== undefined) out.push(controlFor(p, item));
  }
  return out;
}
