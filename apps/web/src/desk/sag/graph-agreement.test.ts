import { expect, it } from "vitest";
import { addressKey } from "@creation-studio/synth";
import { extractSurfaceGraph } from "../../../../../packages/synth/src/node/surface/extract.ts";
import { resolveSagId } from "../../../../../packages/synth/src/node/surface/context.ts";
import { buildSurface } from "./surface.ts";
import { knownIdentity } from "./known.ts";
import { geometryFixture } from "./geometry-fixtures.ts";
import { sagIds } from "./ids.ts";
import { psyTemplate } from "../../pages/Synth/template.ts";
import { specOf } from "../catalog.ts";

it("agrees with SAG on every geometry fixture's identities and semantic families", () => {
  const surface = buildSurface(), graph = extractSurfaceGraph(), song = psyTemplate(); song.title = "Browser checks";
  const instances = surface.modules.map((m) => ({ address: addressKey(geometryFixture(song, { ...m, version: specOf(m.id)!.version }).address), module: m.id }));
  instances.push({ address: "channel:bass/instrument/inst", module: "psybass" });
  const ids = [
    ...surface.commands.map((c) => c.id),
    ...surface.auxiliary.ears.controls.map((c) => c.id),
    ...surface.modules.flatMap((m) => m.parameters.map((p) => p.idPattern)),
    "plate:acid/osc",
    ...surface.windows.flatMap((w) => [w.id, `${w.id}:fixture`, ...surface.auxiliary.window.actions.flatMap((a) => [sagIds.windowAction(a, w.type), sagIds.windowAction(a, w.type, "fixture")])]),
    ...instances.flatMap((n) => [
      ...surface.modules.find((m) => m.id === n.module)!.parameters.map((p) => sagIds.parameter(n.address, p.name)),
      sagIds.parameter(n.address, "invented"),
      ...surface.auxiliary.face.actions.flatMap((a) => a.startsWith("preset.") ? [sagIds.face(a, n.address)] : ["m1", "m2", "c", "0", "1", "8", "127", "128", "999", "-1", "bad"].map((ref) => sagIds.face(a, n.address, ref))),
    ]),
    ...surface.families.browserSections.map((s) => sagIds.browser(s.replace("{pack}", "kit"), "fixture")),
    ...surface.families.sourceKinds.map((k) => sagIds.source(`source:${k}:bass:x`)),
    ...["master", "channel:bass", "bus:space"].flatMap((o) => ["volDb", "pan", "mute", "solo", "sendLevel/space", "invented"].map((p) => sagIds.strip(o, p))),
    "p:channel:bass/instrument/inst#cutoff", "p:channel:bass/instrument/inst#b8_freq", "p:channel:missing/instrument/inst#cutoff",
    "c:confidently-invented", "b:invented:item", "src:source:unknown:bass:x", "c:face.note:channel:bass/instrument/inst#999", "w:plugin:",
  ];
  for (const id of ids) expect(resolveSagId(graph, id, instances).length > 0, id).toBe(knownIdentity(surface, id, instances));
});
