// DAW ontology from docs/workers/briefs/sg-plan.md; schema design credited in glassbox/NOTICE.
import { KGSchema } from "@creation-studio/glassbox";
const structure = (name: string, sourceTypes: string[], targetTypes: string[]) => ({ name, sourceTypes, targetTypes, directed: true, acyclic: true, traversable: true });
export const surfaceSchema = new KGSchema({
  name: "creation-studio-surface-v1",
  nodeTypes: ["module", "param", "port", "category", "op", "preset", "sound", "labs", "finding", "file", "track", "window", "command", "plate"].map((name) => ({ name })),
  edgeTypes: [
    structure("has_param", ["module"], ["param"]),
    structure("has_port", ["module"], ["port"]),
    structure("has_plate", ["module", "window"], ["plate"]),
    structure("on_plate", ["param", "port"], ["plate"]),
    structure("in_category", ["module"], ["category"]),
    structure("preset_for", ["preset"], ["module"]),
    structure("sound_uses", ["sound"], ["module"]),
    structure("accepts", ["op"], ["category", "port"]),
    structure("about", ["finding"], ["module", "param", "port", "category", "op", "preset", "sound", "window", "command", "plate"]),
    structure("sourced_from", ["finding"], ["labs", "op", "file"]),
    structure("supersedes", ["finding"], ["finding"]),
    { name: "contradicts", sourceTypes: ["finding"], targetTypes: ["finding"], directed: false, acyclic: false, traversable: false },
    // Live instance nodes use their static type with a song-qualified name (SG2 overlay).
    structure("instance_of", ["module", "param", "port", "window", "command", "plate"], ["module", "param", "port", "window", "command", "plate"]),
    structure("has_node", ["track"], ["module"]),
    structure("opens", ["command"], ["window"]),
  ],
});

/** Only module/port acceptance is represented. Song owners, versions, ranges and cycles still require validateProposal. */
export const CATEGORY_ACCEPTS: Readonly<Record<string, readonly string[]>> = {
  add: ["modulator"], // Only add/connections with a modulator source; controls/notes/shapes need no module.
  add_insert: ["effect", "utility"], add_branch: ["effect", "utility"],
  remove_insert: ["effect", "utility"], move_insert: ["effect", "utility"],
  set_params: ["instrument", "effect", "utility", "modulator"],
  set_bypass: ["instrument", "effect", "utility", "modulator"],
  apply_preset: ["instrument", "effect", "utility", "modulator"],
};
