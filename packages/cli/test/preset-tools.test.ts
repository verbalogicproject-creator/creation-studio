import { Command } from "commander";
import { describe, expect, it, vi } from "vitest";
import { registerPresetTools } from "../src/preset-tools.ts";
import { readFileSync } from "node:fs";
/** The factory Sounds the index lists (never a pinned count: packs grow). */
const FACTORY_SOUNDS = (JSON.parse(readFileSync(new URL("../../../apps/web/public/sounds/index.json", import.meta.url), "utf8")) as { sounds: unknown[] }).sounds.length;
describe("preset CLI discovery", () => {
  it("returns usable factory presets without taking the cue-pack command", async () => {
    const program = new Command(), out = vi.fn();
    program.command("presets"); registerPresetTools(program, out);
    await program.parseAsync(["presets-of", "comp"], { from: "user" });
    expect(out.mock.calls[0]![1].presets).toHaveLength(4);
    expect(out.mock.calls[0]![1].presets[0]).toMatchObject({ module: { id: "comp" }, params: { ratio: 2 } });
    expect(program.commands.map((c) => c.name())).toEqual(["presets", "presets-of", "sounds"]);
  });
  it("lists Sounds with and without module filtering", async () => {
    const program = new Command(), out = vi.fn(); registerPresetTools(program, out);
    await program.parseAsync(["sounds", "kick"], { from: "user" });
    expect(out.mock.calls[0]![1].sounds).toHaveLength(4);
    await program.parseAsync(["sounds"], { from: "user" });
    expect(out.mock.calls[1]![1].sounds.filter((sound: { origin: string }) => sound.origin === "factory")).toHaveLength(FACTORY_SOUNDS);
  });
});
