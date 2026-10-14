// DAW Wave 1 contract (verbs.ts): every object's verb exists, and no two commands share a key in one scope.
import { describe, expect, it } from "vitest";
import { COMMANDS } from "./registry.ts";
import { DESK_VERBS, FL_KEYMAP, OBJECT_KINDS, OBJECT_VERBS, keysFor } from "./verbs.ts";

const known = new Set([...COMMANDS.map((c) => c.id), ...DESK_VERBS.map((v) => v.id)]);

describe("the desk verbs contract", () => {
  it("lists verbs for every object kind, and every listed verb exists", () => {
    expect(Object.keys(OBJECT_VERBS).sort()).toEqual([...OBJECT_KINDS].sort());
    expect(Object.values(OBJECT_VERBS).flat().filter((id) => !known.has(id))).toEqual([]);
    expect(new Set(DESK_VERBS.map((v) => v.id)).size).toBe(DESK_VERBS.length);
  });

  it("has no key clash within a scope, FL keys included", () => {
    const seen = new Map<string, string>();
    const all = [...COMMANDS.map((c) => ({ ...c, scope: c.scope ?? "desk" })), ...DESK_VERBS.filter((v) => !COMMANDS.some((c) => c.id === v.id))];
    for (const c of all) {
      const keys = keysFor(c.id, c.keys, {});
      if (!keys) continue;
      const slot = `${c.scope ?? "desk"}:${keys}`;
      expect(seen.get(slot), `${c.id} and ${seen.get(slot)} share ${slot}`).toBeUndefined();
      seen.set(slot, c.id);
    }
    expect(Object.keys(FL_KEYMAP).filter((id) => !known.has(id) && id !== "view.browser")).toEqual([]);
  });

  it("lets the workspace override or unbind a key", () => {
    expect(keysFor("window.roll", undefined, {})).toBe("F7");
    expect(keysFor("clip.duplicate", "Ctrl+B", { "clip.duplicate": "Ctrl+D" })).toBe("Ctrl+D");
    expect(keysFor("transport.tap", "T", { "transport.tap": "" })).toBeUndefined();
  });
});
