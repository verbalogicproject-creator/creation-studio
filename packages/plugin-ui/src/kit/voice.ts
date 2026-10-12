import { useEffect, useState } from "react";
import type { ParamBridge, VoiceState } from "../bridge.ts";

/** Subscription owns capture; changing bridge or closing a face releases it. */
export function useVoiceFeed(bridge: ParamBridge): VoiceState | undefined {
  const [state, setState] = useState<VoiceState>();
  useEffect(() => {
    setState(undefined);
    return bridge.voice?.subscribe(setState);
  }, [bridge]);
  return state;
}
