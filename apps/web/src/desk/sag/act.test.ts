import { describe, expect, it } from "vitest";
import { addressKey, allNodes } from "@creation-studio/synth";
import { studioBridge } from "../../pages/Synth/pluginbridge.ts";
import { createSynthStore } from "../../pages/Synth/store.ts";
import { psyTemplate } from "../../pages/Synth/template.ts";
import { specOf } from "../catalog.ts";
import { setParameter } from "./act.ts";

it("SAG set produces one set_params command envelope on the real store", async () => {
  const store = createSynthStore(psyTemplate());
  const { address, node } = [...allNodes(store.getState().song)].find((n) => n.node.module.id === "psybass")!;
  const bound = studioBridge(address, specOf(node.module.id)!, { store, engine: { live: () => {}, touch: () => {}, applied: async () => undefined, ready: () => false } });
  store.setState({ sync: "server" });
  const before = store.getState();
  const value = bound.bridge.get("cutoff").base === 1200 ? 1400 : 1200;
  try {
    expect(await setParameter(bound.bridge, "cutoff", value)).toBe(value);
    const after = store.getState();
    expect(after.undoStack.length).toBe(before.undoStack.length + 1);
    expect(after.pending.length).toBe(before.pending.length + 1);
    expect(after.pending.at(-1)!.commands).toEqual([{ op: "set_params", address, params: { cutoff: value } }]);
    expect(addressKey(address)).toContain("/instrument/");
    await expect(setParameter(bound.bridge, "cutoff", Infinity)).rejects.toThrow();
    expect(store.getState().pending.length).toBe(after.pending.length);
  } finally { bound.dispose(); }
});

it("the mixer adapter commits once and cancels invalid gestures without writing", async () => {
  const { stripGesture } = await import("./strip.ts");
  const store = createSynthStore(psyTemplate()); store.setState({ sync: "server" });
  let touching = 0;
  const engine = { live: () => {}, touch: (on: boolean) => { touching += on ? 1 : -1; } };
  const { gesture, param } = stripGesture("s:channel:bass/volDb", store, engine);
  gesture.set(param, -9); expect(await gesture.commit()).toBe(true);
  expect(store.getState().pending).toHaveLength(1);
  expect(store.getState().undoStack).toHaveLength(1);
  expect(touching).toBe(0);
  const next = stripGesture("s:channel:bass/pan", store, engine);
  expect(() => next.gesture.set(next.param, 2)).toThrow(); next.gesture.cancel();
  expect(store.getState().pending).toHaveLength(1); expect(touching).toBe(0);
});

it("source gestures use macro commands once and balance touch on cancellation", async () => {
  const { sourceGesture } = await import("./source.ts");
  const store = createSynthStore(psyTemplate()); store.setState({ sync: "server" });
  let touching = 0;
  const touch = () => (on: boolean) => { touching += on ? 1 : -1; };
  const g = sourceGesture("src:source:macro:bass:m1", store, () => {}, touch);
  g.gesture.set(g.param, 0.75); expect(await g.gesture.commit()).toBe(true);
  expect(store.getState().pending).toHaveLength(1);
  expect(store.getState().pending[0]!.source).toBe("agent");
  expect(store.getState().song.channels.find((c) => c.id === "bass")!.instrument!.macros.find((m) => m.id === "m1")!.value).toBe(0.75);
  expect(touching).toBe(0);
  const cancelled = sourceGesture("src:source:macro:bass:m1", store, () => {}, touch);
  cancelled.gesture.set(cancelled.param, 0.1); cancelled.gesture.cancel();
  expect(store.getState().pending).toHaveLength(1); expect(touching).toBe(0);
});
