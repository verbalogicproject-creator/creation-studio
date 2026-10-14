import { useControllerPreview } from "../midilearn.ts";
import { sagIds } from "../../../desk/sag/ids.ts";
import { sourceAnchor } from "../../../desk/cables/anchors.ts";
// The controls of the Macros tab: a slider and a knob (the Fader and Knob primitives), an XY pad, a pad and a toggle. Each is a source on the
// patch bay: while it moves, the values its cables make go straight to the engine (live.ts); when it is let go, ONE command commits its `value`
// (an XY pad its `value2` too), so a saved song reopens with the controls where you left them. A latched pad and a toggle commit on each change. A
// pad that springs back commits nothing (it is 0 when let go, which is what the song already holds) and keeps the height of the hit as a velocity.
import type { ConnectionSource, Shape, SurfaceControl } from "@creation-studio/synth";
import { useRef, useState } from "react";
import { useAppliedValue } from "../applied.ts";
import { setTouched } from "../audio.ts";
import type { CtxItem } from "../controls/ContextSheet.tsx";
import { Fader } from "../controls/Fader.tsx";
import { Key } from "../controls/Key.tsx";
import { Knob } from "../controls/Knob.tsx";
import { linearTaper, type ParamSpec } from "../controls/logic.ts";
import { isContextKey } from "../controls/longpress.ts";
import { useLongPress } from "../controls/longpress.ts";
import { XYPad } from "../controls/XYPad.tsx";
import { driveLive, touching } from "../live.ts";
import { synthStore } from "../store.ts";
import { CELL, GAP, controlValueCommand } from "../surface.ts";
import { padVelocity } from "../xy.ts";
import { clockBeat, colourVar, layerSegments, layerName, readAt, shapeName, shapeOf, xOf, yOf, zLightness, zThickness } from "../shapes.ts";
import { shapeValue, useAudio } from "../audio.ts";
import { useSongBeat } from "./ShapeEditor.tsx";
import { useSynth } from "../store.ts";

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
  /** Open the editor of a shape tile. */
  openShape?: (shapeId: string) => void;
  /** The shape a tile shows (the page passes it from the song it is showing); a tile looks it up itself when not given. */
  shape?: Shape;
};

const sourceOf = (c: SurfaceControl, axis?: "y"): ConnectionSource => ({ kind: "control", ref: c.id, ...(axis === undefined ? {} : { axis }) });
const live = (overrides: { source: ConnectionSource; value: number }[]) => driveLive(synthStore.getState().song, overrides);
const commit = (c: SurfaceControl, name: string, value: number, value2?: number) => synthStore.getState().edit(`${name} value`, [controlValueCommand(c.id, value, value2)]);

export function SliderCell({ control: c, name, menu }: CellProps) {
  const preview = useControllerPreview({ kind: "control", ref: c.id });
  const observed = useAppliedValue("@node", `control:${c.id}`);
  const applied = preview ?? observed;
  const horizontal = c.h === 1;
  return (
    <>
      <span className="cs-sfc__name">{name}</span>
      <div className="cs-sfc__body">
        <Fader
          sagId={sagIds.source(sourceAnchor(sourceOf(c)))}
          ctl={`surface.${c.id}.fader`}
          label={name}
          journeyTarget={{ kind: "control", ref: c.id }}
          orientation={horizontal ? "horizontal" : "vertical"}
          height={Math.max(56, c.h * CELL + (c.h - 1) * GAP - 92)}
          scale={false}
          cap={capOfColour(c.colour)}
          value={(applied ?? c.value) * 100}
          spec={SPEC}
          taper={linearTaper(SPEC)}
          onChange={(v) => live([{ source: sourceOf(c), value: v / 100 }])}
          onCommit={(v) => commit(c, name, v / 100)}
          onTouch={touching([sourceOf(c)])}
          menu={menu}
        />
      </div>
    </>
  );
}

export function KnobCell({ control: c, name, menu }: CellProps) {
  const preview = useControllerPreview({ kind: "control", ref: c.id });
  const observed = useAppliedValue("@node", `control:${c.id}`);
  const applied = preview ?? observed;
  return (
    <div className="cs-sfc__body">
      <Knob
        sagId={sagIds.source(sourceAnchor(sourceOf(c)))}
        ctl={`surface.${c.id}.knob`}
        label={name}
        journeyTarget={{ kind: "control", ref: c.id }}
        size="sm"
        value={(applied ?? c.value) * 100}
        spec={SPEC}
        onChange={(v) => live([{ source: sourceOf(c), value: v / 100 }])}
        onCommit={(v) => commit(c, name, v / 100)}
        onTouch={touching([sourceOf(c)])}
        menu={menu}
      />
    </div>
  );
}

export function XYCell({ control: c, name, openMenu, openValues }: CellProps) {
  const preview = useControllerPreview({ kind: "control", ref: c.id });
  const observedX = useAppliedValue("@node", `control:${c.id}`);
  const x = preview ?? observedX ?? c.value;
  const y = useAppliedValue("@node", `control:${c.id}/y`) ?? c.value2 ?? 0;
  const both = (v: { x: number; y: number }) => [{ source: sourceOf(c), value: v.x }, { source: sourceOf(c, "y"), value: v.y }];
  return (
    <>
      <span className="cs-sfc__name">{name}</span>
      <div className="cs-sfc__body">
        <XYPad sagId={sagIds.source(sourceAnchor(sourceOf(c)))} ctl={`surface.${c.id}.xy`} label={name} journeyTarget={{ kind: "control", ref: c.id }} x={x} y={y} onChange={(v) => live(both(v))} onCommit={(v) => commit(c, name, v.x, v.y)} onTouch={touching([sourceOf(c), sourceOf(c, "y")])} onOpenValues={openValues} onLongPress={openMenu} />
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
    touching([source])(on);
    live([{ source, value: on ? 1 : 0 }]);
  };
  const preview = useControllerPreview({ kind: "control", ref: c.id });
  const on = preview !== undefined ? preview >= 0.5 : c.latch ? c.value >= 0.5 : held;
  const box = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  };
  return (
    <button
      type="button"
      className={`cs-padkey${on ? " is-on" : ""}`}
      data-sag-id={sagIds.source(sourceAnchor(sourceOf(c)))} data-ctl={`surface.${c.id}.pad`}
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
  const preview = useControllerPreview({ kind: "control", ref: c.id });
  const on = (preview ?? c.value) >= 0.5;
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

const TILE_W = 176, TILE_H = 64;

/** A shape tile: a small live preview of every layer (muted ones dimmed, z as thickness and shade) with a dot on each layer at the shape's clock position. Tap opens the editor. */
export function ShapeCell({ control: c, name, openMenu, openShape, shape: given }: CellProps) {
  const found = useSynth((s) => (c.shape === undefined ? undefined : shapeOf(s.song, c.shape)));
  const shape = given ?? found;
  const playing = useAudio((s) => s.playing);
  const songBeat = useSongBeat(playing);
  const lp = useLongPress(openMenu);
  if (shape === undefined) return <div className="cs-sfc__body">This tile shows a shape that is not in the song.</div>;
  const plot = { width: TILE_W, height: TILE_H, length: shape.lengthBeats };
  const beat = shape.clock.kind !== "song" ? 0 : clockBeat(shape, playing ? songBeat : shape.clock.start);
  return (
    <button
      type="button"
      className="cs-shapetile"
      data-ctl={`surface.${c.id}.shape`}
      aria-label={`${name || shapeName(shape)}: a shape of ${shape.layers.length} ${shape.layers.length === 1 ? "layer" : "layers"}. Tap to edit.`}
      style={{ width: "100%", height: "100%", padding: 0, background: "var(--cs-well)", border: 0, borderRadius: "var(--cs-radius-key)", minHeight: 44 }}
      {...lp.handlers}
      onClick={() => {
        if (lp.suppressClick()) return;
        openShape?.(shape.id);
      }}
    >
      <svg viewBox={`0 0 ${TILE_W} ${TILE_H}`} width="100%" height="100%" preserveAspectRatio="none" aria-hidden="true">
        {shape.layers.map((l, i) => (
          <g key={l.id} opacity={l.muted ? 0.3 : 1} strokeDasharray={l.muted ? "4 3" : undefined}>
            {layerSegments(shape, l, plot, 48).map((g, k) => (
              <line key={k} x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2} stroke={colourVar(l.colour)} strokeLinecap="round" strokeWidth={g.z === undefined ? 1.6 : Math.max(1, zThickness(g.z) * 0.6)} strokeOpacity={g.z === undefined ? 1 : zLightness(g.z)} vectorEffect="non-scaling-stroke" />
            ))}
            {!l.muted && <circle data-ctl={`surface.${c.id}.dot.${i + 1}`} cx={xOf(plot, beat)} cy={yOf(plot, (playing ? shapeValue(shape.id, l.id, "y") : undefined) ?? readAt(shape, l.points, beat))} r={3.2} fill={colourVar(l.colour)} stroke="var(--cs-text)" strokeWidth={1} />}
          </g>
        ))}
      </svg>
    </button>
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
    case "shape":
      return (
        <>
          <span className="cs-sfc__name">{props.name}</span>
          <div className="cs-sfc__body">
            <ShapeCell {...props} />
          </div>
        </>
      );
  }
}
