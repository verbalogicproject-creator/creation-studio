import { describe, expect, it } from "vitest";
import { readDrag, isDeskDrag, readEffectDrag } from "./drag.ts";
import { DRAG_MIME } from "./registry.ts";

const dt = (data: Record<string, string>) => ({ types: Object.keys(data), getData: (t: string) => data[t] ?? "" });

describe("readDrag", () => {
  it("reads a desk payload and filters by kind", () => {
    const d = dt({ [DRAG_MIME]: JSON.stringify({ kind: "module", module: "proeq", version: "0.1.0", category: "effect" }) });
    expect(isDeskDrag(d)).toBe(true);
    expect(readDrag(d)?.kind).toBe("module");
    expect(readDrag(d, ["module"])?.module).toBe("proeq");
    expect(readDrag(d, ["sample", "pack-file"])).toBeUndefined();
  });
  it("ignores other apps' drops and broken data", () => {
    expect(readDrag(dt({ "text/plain": "hi" }))).toBeUndefined();
    expect(readDrag(dt({ [DRAG_MIME]: "{not json" }))).toBeUndefined();
    expect(readDrag(dt({ [DRAG_MIME]: JSON.stringify({ kind: "virus" }) }))).toBeUndefined();
    expect(readDrag(null)).toBeUndefined();
  });
  it("knows the song and pack-file kinds", () => {
    expect(readDrag(dt({ [DRAG_MIME]: JSON.stringify({ kind: "pack-file", pack: "p1", path: "a/kick.wav", midi: false }) }), ["pack-file"])?.path).toBe("a/kick.wav");
    expect(readDrag(dt({ [DRAG_MIME]: JSON.stringify({ kind: "song", song: "song-1", title: "Idea" }) }), ["song"])?.song).toBe("song-1");
  });
  it("accepts only effect modules for an instrument effects chain", () => {
    expect(readEffectDrag(dt({ [DRAG_MIME]: JSON.stringify({ kind: "module", module: "proeq", version: "0.1.0", category: "effect" }) }))?.module).toBe("proeq");
    expect(readEffectDrag(dt({ [DRAG_MIME]: JSON.stringify({ kind: "module", module: "acid", version: "0.1.0", category: "instrument" }) }))).toBeUndefined();
    expect(readEffectDrag(dt({ [DRAG_MIME]: JSON.stringify({ kind: "module", module: "utility", version: "0.1.0", category: "utility" }) }))).toBeUndefined();
  });
});
