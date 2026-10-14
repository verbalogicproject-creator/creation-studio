import { afterEach, expect, it } from "vitest";
import { applyCommands, Workspace } from "@creation-studio/synth";
import { addOracleTrackCommands, addTrackCommands, TRACK_MODULES } from "./addtrack.ts";
import { psyTemplate } from "./template.ts";
import { synthStore } from "./store.ts";
import { getSelection } from "../../desk/selection.ts";
import { workspaceStore } from "../../desk/workspace.ts";
import { installTrackFollow } from "../../desk/editors/actions.ts";
let stop: (() => void) | undefined;
afterEach(() => { stop?.(); stop = undefined; });
it("starts every instrument with a home lane and clip, except Sample Synth and the Oracle grid", () => {
  for (const module of TRACK_MODULES) {
    const base = psyTemplate(), commands = addTrackCommands(base, module.id)!;
    const after = applyCommands(base, commands).song;
    const channel = after.channels.at(-1)!;
    const home = after.lanes.find((l) => l.channel === channel.id)!;
    expect(home, module.id).toBeDefined();
    expect(home.blocks, module.id).toHaveLength(module.id === "samplesynth" ? 0 : 1);
    if (module.id !== "samplesynth") {
      const pattern = after.patterns.find((p) => p.id === home.blocks[0]!.pattern)!;
      expect(pattern.kind).toBe("midi");
      if (pattern.kind === "midi") expect(pattern.notes[channel.id]?.length, module.id).toBeGreaterThan(0);
    }
    synthStore.getState().loadSong(base, { sync: "memory" });
    workspaceStore.getState().load(Workspace.parse({}));
    stop = installTrackFollow();
    expect(synthStore.getState().edit(`Add ${module.id}`, commands)).toBe(true);
    expect(getSelection()).toMatchObject({ channel: channel.id, lane: home.id });
    expect(workspaceStore.getState().windows.some((w) => w.type === "instrument" && w.ref.kind === "channel" && w.ref.id === channel.id)).toBe(true);
    expect(workspaceStore.getState().windows.some((w) => w.type === (module.id === "samplesynth" ? "samples" : module.id === "kick" || module.id === "drumkit" ? "steps" : "roll"))).toBe(true);
    expect(synthStore.getState().undoStack).toHaveLength(1);
    stop(); stop = undefined;
  }
  const base = psyTemplate(), oracle = applyCommands(base, addOracleTrackCommands(base)).song;
  expect(oracle.lanes).toEqual(base.lanes); expect(oracle.patterns).toEqual(base.patterns);
  expect(oracle.oracle).toHaveLength(base.oracle.length + 1);
});
