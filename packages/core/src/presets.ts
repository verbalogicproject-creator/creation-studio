// Preset packs: YAML files in presets/, one per project or use case. A cue is a ready
// prompt with its model, export profile and loop setting; a pack's rules apply to all cues.
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { presetsDir } from "./config.ts";

export type Cue = {
  id: string;
  title: string;
  model: "clip" | "pro";
  prompt: string;
  brief?: string;
  profile?: string;
  loop?: number;
  images?: string[];
};

export type Pack = {
  pack: string;
  label: string;
  description?: string;
  rules?: { instrumental?: boolean; guidance?: string; defaults?: { profile?: string; loop?: number } };
  cues: Cue[];
  file: string;
};

export function packs(): Pack[] {
  if (!fs.existsSync(presetsDir)) return [];
  return fs
    .readdirSync(presetsDir)
    .filter((f) => /\.ya?ml$/.test(f))
    .sort()
    .map((f) => ({ ...(YAML.parse(fs.readFileSync(path.join(presetsDir, f), "utf8")) as Omit<Pack, "file">), file: f }));
}

/** "parents/arrival" → the pack and cue. */
export function findCue(ref: string): { pack: Pack; cue: Cue } {
  const [packId, cueId] = ref.split("/");
  const pack = packs().find((p) => p.pack === packId);
  if (!pack) throw new Error(`No preset pack "${packId}". Packs: ${packs().map((p) => p.pack).join(", ")}`);
  const cue = pack.cues.find((c) => c.id === cueId);
  if (!cue) throw new Error(`No cue "${cueId}" in ${packId}. Cues: ${pack.cues.map((c) => c.id).join(", ")}`);
  return { pack, cue };
}
