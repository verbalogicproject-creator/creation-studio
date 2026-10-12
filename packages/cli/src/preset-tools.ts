import type { Command } from "commander";
import { factoryPresets, userPresets, listSounds } from "@creation-studio/synth/node";
export function registerPresetTools(program: Command, out: (human: string, data: unknown) => void) {
  program.command("presets-of").description("List factory and user module presets. Free; apply with apply_preset.").argument("<module>").action((module: string) => {
    const presets = [...factoryPresets(module), ...userPresets(module)];
    out(presets.map((p) => `${p.id}\t${p.name}\t${p.origin}`).join("\n"), { presets });
  });
  program.command("sounds").description("List factory and user instrument Sounds. Free; apply with apply_sound.").argument("[module]").action((module?: string) => {
    const sounds = listSounds(module);
    out(sounds.map((s) => `${s.module.id}\t${s.id}\t${s.name}\t${s.origin}`).join("\n"), { sounds });
  });
}
