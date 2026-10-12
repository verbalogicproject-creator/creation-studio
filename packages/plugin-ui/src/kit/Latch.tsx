import { parameterAttributes } from "./sag.ts";
import { commitToggle } from "./controls.ts";
import { ParamMenu } from "./ParamMenu.tsx";
import { Port } from "./Port.tsx";
import { isModulated, specOfParam, stateProps, useParam, type ForcedState } from "./state.ts";
import type { ParamBridge } from "../bridge.ts";

/** A square key that sinks when on, with an amber bar. Driven by a 0/1 parameter, or by `on` and `onToggle`. */
export function Latch(props: { label: string; state?: ForcedState } & ({ bridge: ParamBridge; param: string; disabled?: boolean } | { on: boolean; onToggle: (on: boolean) => void; disabled?: boolean })) {
  if ("bridge" in props) return <BoundLatch {...props} />;
  return <LatchView label={props.label} on={props.on} disabled={props.disabled ?? false} modulated={false} state={props.state} onClick={() => props.onToggle(!props.on)} />;
}

function BoundLatch({ bridge, param, label, state, disabled }: { bridge: ParamBridge; param: string; label: string; state?: ForcedState; disabled?: boolean }) {
  const spec = specOfParam(bridge, param);
  const v = useParam(bridge, param);
  const on = (v.gesture ?? v.base) >= (spec.min + spec.max) / 2;
  const off = disabled || !spec.caps.editable;
  return (
    <ParamMenu bridge={bridge} param={param}><LatchView sag={parameterAttributes(bridge.address, param)} label={label} on={on} disabled={off} modulated={isModulated(v)} state={state} onClick={() => { void commitToggle(bridge, param, on); }}
      port={<Port address={bridge.address} param={param} cabled={(v.modulation?.cables ?? 0) > 0} />} /></ParamMenu>
  );
}

function LatchView({ sag, label, on, disabled, modulated, state, onClick, port }: { sag?: ReturnType<typeof parameterAttributes>; label: string; on: boolean; disabled: boolean; modulated: boolean; state?: ForcedState; onClick: () => void; port?: React.ReactNode }) {
  const sp = stateProps("pf-latch", state, disabled, modulated);
  return (
    <span className="pf-latch-wrap">
      <button type="button" {...sp} {...sag} role="switch" aria-checked={on} aria-label={label} onClick={disabled ? undefined : onClick}>
        <span className="pf-latch-bar" aria-hidden="true" />
        <span className="pf-legend">{label}</span>
      </button>
      {port}
    </span>
  );
}
