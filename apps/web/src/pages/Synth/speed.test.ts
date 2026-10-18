// The speed lane's store-level contracts. Browser worklets deliver guard edges here; the
// AudioContext itself is covered by the transport tests in packages/synth.
import { afterEach, expect, it, vi } from "vitest";
import { setGuardActive, useAudio } from "./audio.ts";
import { read } from "./session.ts";

afterEach(() => { useAudio.setState({ guardActive: false, playing: false }); });

it("writes the guard store only when a guard message crosses an edge", () => {
  useAudio.setState({ guardActive: false });
  const writes = vi.fn();
  const unsubscribe = useAudio.subscribe(writes);
  for (const active of [false, false, true, true, true, false, false]) setGuardActive(active);
  unsubscribe();
  expect(writes).toHaveBeenCalledTimes(2);
  expect(writes.mock.calls.map(([state]) => state.guardActive)).toEqual([true, false]);
});

it("keeps the session snapshot while none of its fields changed", () => {
  const first = read();
  expect(read()).toBe(first);
  setGuardActive(!useAudio.getState().guardActive);
  expect(read()).toBe(first);
  useAudio.setState({ playing: !first.playing });
  expect(read()).not.toBe(first);
});
