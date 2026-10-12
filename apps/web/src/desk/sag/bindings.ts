import type { ParamBridge } from "@creation-studio/plugin-ui";

// The host owns face bridges. SAG borrows that exact bridge so automation arming, A/B
// state and live subscriptions survive an act; it never creates a second face state.
const bindings = new Map<string, ParamBridge>();
export function bindSagBridge(windowId: string, bridge: ParamBridge): () => void {
  bindings.set(windowId, bridge);
  return () => { if (bindings.get(windowId) === bridge) bindings.delete(windowId); };
}
export const sagBridgeFor = (windowId: string) => bindings.get(windowId);
