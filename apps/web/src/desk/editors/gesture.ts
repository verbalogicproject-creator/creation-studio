import type { Gesture as RollGesture } from "../../pages/Synth/rollgesture.ts";
import type { Gesture as PlaylistGesture } from "../../pages/Synth/playlistgesture.ts";

/** Keep each phone gesture intact, but let desktop double-click handlers open rather than delete.
 * Pointer history belongs to one drag on the desk; pinch cancellation and long presses still delegate.
 */
export function freshPointerGesture<T extends RollGesture | PlaylistGesture>(make: () => T): T {
  let current = make();
  return new Proxy(current, {
    get(_target, key) {
      if (key === "down") return (...args: Parameters<T["down"]>) => { current = make(); current.down(args[0], args[1]); };
      const value: unknown = Reflect.get(current, key);
      return typeof value === "function" ? value.bind(current) : value;
    },
  });
}
