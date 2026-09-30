// The controls of the Macros tab: a slider and a knob (the Fader and Knob primitives), an XY pad, a pad and a toggle. Each is a source on the
// patch bay: while it moves, the values its cables make go straight to the engine (live.ts); when it is let go, ONE command commits its `value`
// (an XY pad its `value2` too), so a saved song reopens with the controls where you left them. A latched pad and a toggle commit on each change. A
// pad that springs back commits nothing (it is 0 when let go, which is what the song already holds) and keeps the height of the hit as a velocity.
import type { ConnectionSource, SurfaceControl } from "@creation-studio/synth";
import { useRef, useState } from "react";
import { setTouched } from "../audio.ts";
import type { CtxItem } from "../controls/ContextSheet.tsx";
import { Fader } from "../controls/Fader.tsx";
import { Key } from "../controls/Key.tsx";
import { Knob } from "../controls/Knob.tsx";
import { linearTaper, type ParamSpec } from "../controls/logic.ts";
import { isContextKey } from "../controls/longpress.ts";
import { useLongPress } from "../controls/longpress.ts";
import { XYPad } from "../controls/XYPad.tsx";
import { driveLive } from "../live.ts";
import { synthStore } from "../store.ts";
import { CELL, GAP, controlValueCommand } from "../surface.ts";
import { padVelocity } from "../xy.ts";

const SPEC: ParamSpec = { min: 0, max: 100, unit: "%", default: 0, decimals: 0 };
const CAPS = ["red", "yellow", "blue", "white", "green"] as const;
export const capOfColour = (colour: string | undefined): (typeof CAPS)[number] => (CAPS as readonly string[]).includes(colour ?? "") ? (colour as (typeof CAPS)[number]) : "yellow";

export type CellProps = {
  control: SurfaceControl;
  /** What a person sees (its name, or "Slider 2"). */
  name: string;
  /** The items of its menu, made when it opens. */
  menu: () => CtxItem[];
  /** Open the menu now (a long press on a control that has no menu of its own). */
  openMenu: () => void;
  /** Open the two number fields of an XY pad. */
  openValues: () => void;
};

const sourceOf = (c: SurfaceControl, axis?: "y"): ConnectionSource => ({ kind: "control", ref: c.id, ...(axis === undefined ? {} : { axis }) });
const live = (overrides: { source: ConnectionSource; value: number }[]) => driveLive(synthStore.getState().song, overrides);
const commit = (c: SurfaceControl, name: string, value: number, value2?: number) => synthStore.getState().edit(`${name} value`, [controlValueCommand(c.id, value, value2)]);

export function SliderCell({ control: c, name, menu }: CellProps) {
  const horizontal = c.h === 1;
  return (
    <>
      <span className="cs-sfc__name">{name}</span>
      <div className="cs-sfc__body">
        <Fader
          ctl={`surface.${c.id}.fader`}
          label={name}
          orientation={horizontal ? "horizontal" : "vertical"}
          height={Math.max(56, c.h * CELL + (c.h - 1) * GAP - 92)}
          scale={false}
          cap={capOfColour(c.colour)}
          value={c.value * 100}
          spec={SPEC}
          taper={linearTaper(SPEC)}
          onChange={(v) => live([{ source: sourceOf(c), value: v / 100 }])}
          onCommit={(v) => commit(c, name, v / 100)}
          onTouch={setTouched}
          menu={menu}
        />
      </div>
    </>
  );
}

export function KnobCell({ control: c, name, menu }: CellProps) {
  return (
    <div className="cs-sfc__body">
      <Knob
        ctl={`surface.${c.id}.knob`}
        label={name}
        size="sm"
        value={c.value * 100}
        spec={SPEC}
        onChange={(v) => live([{ source: sourceOf(c), value: v / 100 }])}
        onCommit={(v) => commit(c, name, v / 100)}
        onTouch={setTouched}
        menu={menu}
      />
    </div>
  );
}

export function XYCell({ control: c, name, openMenu, openValues }: CellProps) {
  const y = c.value2 ?? 0;
  const both = (v: { x: number; y: number }) => [{ source: sourceOf(c), value: v.x }, { source: sourceOf(c, "y"), value: v.y }];
  return (
    <>
      <span className="cs-sfc__name">{name}</span>
      <div className="cs-sfc__body">
        <XYPad ctl={`surface.${c.id}.xy`} label={name} x={c.value} y={y} onChange={(v) => live(both(v))} onCommit={(v) => commit(c, name, v.x, v.y)} onTouch={setTouched} onOpenValues={openValues} onLongPress={openMenu} />
      </div>
    </>
  );
}

/** A pad: down is 1, up is 0 (a latched pad flips on each tap). The height of the hit is its velocity, kept for later and shown as data-velocity. */
export function PadCell({ control: c, name, openMenu }: CellProps) {
  const [held, setHeld] = useState(false);
  const velocity = useRef(1);
  const source = sourceOf(c);
  const press = (on: boolean) => {
    setHeld(on);
    setTouched(on);
    live([{ source, value: on ? 1 : 0 }]);
  };
  const on = c.latch ? c.value >= 0.5 : held;
  const box = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  };
  return (
    <button
      type="button"
      className={`cs-padkey${on ? " is-on" : ""}`}
      data-ctl={`surface.${c.id}.pad`}
      data-velocity={held ? velocity.current : undefined}
      aria-pressed={on}
      aria-label={`${name}, pad${c.latch ? ", latching" : ""}`}
      onPointerDown={(e) => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        velocity.current = padVelocity(box(e.currentTarget), e.clientY);
        if (c.latch) {
          const next = c.value >= 0.5 ? 0 : 1;
          live([{ source, value: next }]);
          commit(c, name, next);
          return;
        }
        e.currentTarget.setPointerCapture?.(e.pointerId);
        press(true);
      }}
      onPointerUp={() => !c.latch && held && press(false)}
      onPointerCancel={() => !c.latch && held && press(false)}
      onKeyDown={(e) => {
        if (isContextKey(e)) return void (e.preventDefault(), openMenu());
        if ((e.key === " " || e.key === "Enter") && !e.repeat) {
          e.preventDefault();
          velocity.current = 1;
          if (c.latch) {
            const next = c.value >= 0.5 ? 0 : 1;
            live([{ source, value: next }]);
            commit(c, name, next);
          } else press(true);
        }
      }}
      onKeyUp={(e) => {
        if ((e.key === " " || e.key === "Enter") && !c.latch && held) press(false);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        openMenu();
      }}
    >
      {name}
    </button>
  );
}

export function ToggleCell({ control: c, name, openMenu }: CellProps) {
  const lp = useLongPress(openMenu);
  const on = c.value >= 0.5;
  return (
    <div className="cs-sfc__body">
      <Key
        ctl={`surface.${c.id}.toggle`}
        toggle
        on={on}
        label={name}
        ariaLabel={`${name}, toggle, ${on ? "on" : "off"}`}
        extra={lp.handlers as never}
        onClick={() => {
          if (lp.suppressClick()) return;
          const next = on ? 0 : 1;
          live([{ source: sourceOf(c), value: next }]);
          commit(c, name, next);
        }}
      />
    </div>
  );
}

export function SurfaceControlView(props: CellProps) {
  switch (props.control.type) {
    case "slider":
      return <SliderCell {...props} />;
    case "knob":
      return <KnobCell {...props} />;
    case "xy":
      return <XYCell {...props} />;
    case "pad":
      return <PadCell {...props} />;
    case "toggle":
      return <ToggleCell {...props} />;
  }
}
