import type { Gesture, ParamBridge } from "@creation-studio/plugin-ui";

/** Cancel kit drags when a face/deck unmounts (including a pad selection change), without changing the frozen kit. */
export function createGestureScope(source: ParamBridge) {
  const open = new Set<Gesture>();
  const bridge: ParamBridge = {
    address: source.address, spec: source.spec, scale: source.scale,
    capabilities: source.capabilities, presets: source.presets, analysis: source.analysis, audition: source.audition, context: source.context,
    get: (param) => source.get(param),
    subscribe: (listener) => source.subscribe(listener),
    set: (param, value) => source.set(param, value),
    action: (name, payload) => source.action(name, payload),
    begin(params) {
      const inner = source.begin(params);
      let active = true;
      const g: Gesture = {
        set: (param, value) => { if (active) inner.set(param, value); },
        commit: () => { if (!active) return false; active = false; open.delete(g); return inner.commit(); },
        cancel: () => { if (!active) return; active = false; open.delete(g); inner.cancel(); },
      };
      open.add(g);
      return g;
    },
  };
  return { bridge, cancel: () => { for (const gesture of open) gesture.cancel(); } };
}
