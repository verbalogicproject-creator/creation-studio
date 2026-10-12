import { portAnchor } from "../bridge.ts";
import type { ForcedState } from "./state.ts";

/** A 7 px ring in patina, filled when cabled. The cable layer finds it by `data-port` (hidden in a VST host by the CSS). */
export function Port({ address, param, cabled = false, state }: { address: string; param: string; cabled?: boolean; state?: ForcedState }) {
  return (
    <span
      className={`pf-port${cabled ? " is-cabled" : ""}${state ? ` is-${state}` : ""}`}
      data-port={portAnchor(address, param)}
      data-cabled={cabled ? "true" : "false"}
      aria-hidden="true"
    />
  );
}
