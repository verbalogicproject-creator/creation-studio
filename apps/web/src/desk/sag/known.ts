import type { SagSurface } from "./surface.ts";
import { sagIds } from "./ids.ts";
import { isGlassboxIdentity } from "../glassbox/ids.ts";
import { isEarsIdentity } from "../ears/ids.ts";

/** Patterns are constrained by their semantic families, never a blanket prefix pass. */
export function knownIdentity(surface: SagSurface, id: string, instances: readonly { address: string; module: string }[]): boolean {
  if (surface.auxiliary.midi.actions.some((action) => id.startsWith(`c:midi.${action}:`) && /^[A-Za-z0-9%._!~*'()-]+$/.test(id.slice(`c:midi.${action}:`.length)))) return true;
  if (surface.windows.some((w) => w.type === "ears") && isEarsIdentity(id)) return true;
  if (surface.windows.some((w) => w.type === "glassbox") && isGlassboxIdentity(id)) return true;
  if (surface.auxiliary.window.actions.some((action) => surface.windows.some((w) => id === sagIds.windowAction(action, w.type) || w.multi && id.startsWith(`${sagIds.windowAction(action, w.type)}:`)))) return true;
  if (instances.some((n) => surface.auxiliary.face.actions.some((action) => {
    const base = sagIds.face(action, n.address);
    if (action.startsWith("preset.") || action === "chain.add") return id === base;
    if (!id.startsWith(`${base}#`)) return false;
    const ref = id.slice(base.length + 1);
    if (action.startsWith("chain.")) return /^[A-Za-z0-9._:-]+$/.test(ref);
    if (action === "operator") return ["m1", "m2", "c"].includes(ref);
    return /^\d+$/.test(ref) && Number(ref) >= ((action === "pad" || action === "band") ? 1 : 0) && Number(ref) <= ((action === "pad" || action === "band") ? 8 : 127);
  }))) return true;
  if (surface.commands.some((c) => c.id === id)) return true;
  if (surface.windows.some((w) => id === w.id || w.multi && id.startsWith(`${w.id}:`) && id.length > w.id.length + 1)) return true;
  if (instances.some((n) => surface.modules.find((m) => m.id === n.module)?.parameters.some((p) => sagIds.parameter(n.address, p.name) === id))) return true;
  if (/^s:(?:master|channel:[^/]+|bus:[^/]+)\/(?:volDb|pan|mute|solo|sendLevel\/[^/]+)$/.test(id)) return true;
  if (/^b:pack:[^:]+:.+$/.test(id)) return true;
  if (surface.families.browserSections.filter((s) => !s.includes("{")).some((s) => id.startsWith(`b:${s}:`) && id.length > s.length + 3)) return true;
  return surface.families.sourceKinds.some((kind) => id.startsWith(`src:source:${kind}:`) && /^src:source:[^:]+:[^:]+:.+$/.test(id));
}
