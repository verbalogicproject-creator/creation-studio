// Every message the render Worker declares has a handler (2026-10-14: the MIDI lane declared `midi` and the main thread posted it,
// but the Worker never handled it, so modulate links never moved in the browser; tests that drive RenderAhead directly missed it).
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const src = fs.readFileSync(path.resolve(import.meta.dirname, "../src/host/browser/transport-worker.ts"), "utf8");

describe("the render Worker's messages", () => {
  it("handles every message type it declares", () => {
    const decl = src.slice(src.indexOf("type Msg ="), src.indexOf(";\n", src.indexOf("type Msg =")));
    const declared = [...decl.matchAll(/type: "(\w+)"/g)].map((m) => m[1]!).filter((t) => t !== "init");
    const handled = new Set([...src.matchAll(/data\.type === "(\w+)"/g)].map((m) => m[1]!));
    expect(declared.length).toBeGreaterThan(10);
    expect(declared.filter((t) => !handled.has(t))).toEqual([]);
  });
});
