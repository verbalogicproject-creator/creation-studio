import { useGestureReporter, type ControlReport } from "./useGestureReporter.ts";
// The pointer, key and typed-entry behaviour of a Knob or a Fader. The maths is in logic.ts (and
// tested there); this hook only turns browser events into those calls.
//
// One gesture = live values while it lasts (onChange, for the engine) and ONE onCommit when it
// ends (for the song, so it is one undo step). A key press is a gesture too: nudges within half
// a second are joined into one commit.
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useFineMode } from "./fine.ts";
import { createLongPress, isContextKey, type LongPress } from "./longpress.ts";
import { TAP_SLOP, dragEnd, dragMove, dragStart, keyToNudge, nudge, type Drag, type ParamSpec, type Taper, type Tap } from "./logic.ts";

export type ValueControlOptions = {
  report?: ControlReport;
  spec: ParamSpec;
  taper: Taper;
  value: number;
  disabled?: boolean;
  /** Which way the drag runs: a knob drags up (y), a horizontal fader right (x). */
  axis: "x" | "y";
  /** Pixels of drag for the full range. */
  travel: () => number;
  /** A live value while dragging, typing arrow keys or setting a number. Goes to the engine. */
  onChange?: (value: number) => void;
  /** The value the gesture ended on. Goes to the song. Called once per gesture. */
  onCommit?: (value: number) => void;
  /** Pointer down / up (and key and entry bursts): the transport renders closer to the playhead while touched. */
  onTouch?: (active: boolean) => void;
  /**
   * A press held for half a second without moving (or the context-menu key, Shift+F10, or a right click): opens the
   * control's menu. The press that fired it does nothing else: no drag, no value change, no double-tap reset.
   */
  onLongPress?: () => void;
};

/** How long after the last arrow key the nudges are committed as one edit. */
const KEY_COMMIT_MS = 500;

type Session = { id: number; d: Drag; last: number; emitted: number; extras: Set<number>; cleanup: () => void; lp: LongPress | undefined; long: boolean };

export function useValueControl(options: ValueControlOptions) {
  const reported = useGestureReporter<number, ValueControlOptions>(options);
  const latest = useRef(reported);
  latest.current = reported;

  const [live, setLive] = useState<number | null>(null);
  const [active, setActive] = useState(false);
  const [fine, setFine] = useState(false);
  const [entryOpen, setEntryOpen] = useState(false);

  const session = useRef<Session | null>(null);
  const lastTap = useRef<Tap | undefined>(undefined);
  const keys = useRef<{ timer: number; value: number } | null>(null);
  const swallowUntil = useRef(0);
  const cleanupRef = useRef<(() => void) | null>(null);

  const flushKeys = useCallback(() => {
    const k = keys.current;
    if (k === null) return;
    window.clearTimeout(k.timer);
    keys.current = null;
    setLive(null);
    latest.current.onCommit?.(k.value);
    latest.current.onTouch?.(false);
  }, []);

  const finish = useCallback(
    (e: { pointerId: number; clientX: number; clientY: number }, cancelled: boolean) => {
      const s = session.current;
      if (s === null || e.pointerId !== s.id) return;
      session.current = null;
      const o = latest.current;
      const up = { t: performance.now(), x: e.clientX, y: e.clientY };
      s.lp?.cancel();
      const end = cancelled || s.long ? ({ kind: "none" } as const) : dragEnd(s.d, up, lastTap.current, o.spec);
      if (s.long) lastTap.current = undefined;
      if (end.kind === "commit") {
        lastTap.current = undefined;
        o.onCommit?.(end.value);
      } else if (end.kind === "reset") {
        lastTap.current = undefined;
        if (o.value !== o.spec.default) {
          o.onChange?.(o.spec.default);
          o.onCommit?.(o.spec.default);
        }
      } else {
        lastTap.current = end.kind === "tap" ? end.tap : undefined;
        // The drag moved the engine but committed nothing (cancelled, or back where it started): put the engine back.
        if (s.emitted !== s.d.startValue) o.onChange?.(s.d.startValue);
      }
      setActive(false);
      setFine(false);
      setLive(null);
      o.onTouch?.(false);
      // The window listeners stay while an extra finger is still down: it must not press anything when it lifts.
      if (s.extras.size === 0) s.cleanup();
    },
    [],
  );

  const onPointerDown = useCallback(
    (e: PointerEvent<HTMLElement>) => {
      const o = latest.current;
      if (o.disabled === true || session.current !== null) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if ((e.target as Element).closest("[data-tape]") !== null) return;
      flushKeys();
      e.currentTarget.setPointerCapture(e.pointerId);
      const s: Session = {
        id: e.pointerId,
        d: dragStart(o.value, o.spec, o.taper, { t: performance.now(), x: e.clientX, y: e.clientY }),
        last: o.axis === "y" ? e.clientY : e.clientX,
        emitted: o.value,
        extras: new Set(),
        cleanup: () => undefined,
        lp: undefined,
        long: false,
      };
      if (o.onLongPress !== undefined) {
        s.lp = createLongPress(() => {
          s.long = true;
          latest.current.onLongPress?.();
        });
        s.lp.down(e.clientX, e.clientY);
      }
      session.current = s;
      setActive(true);
      o.onTouch?.(true);

      // A second finger held anywhere switches this drag to fine mode. It must not press whatever it lands on.
      const extraDown = (ev: globalThis.PointerEvent) => {
        if (session.current === null || ev.pointerId === s.id) return;
        s.extras.add(ev.pointerId);
        ev.stopPropagation();
        setFine(true);
      };
      const extraUp = (ev: globalThis.PointerEvent) => {
        if (!s.extras.delete(ev.pointerId)) return;
        swallowUntil.current = performance.now() + 400;
        if (session.current === s) {
          if (s.extras.size === 0) setFine(false);
        } else if (s.extras.size === 0) window.setTimeout(s.cleanup, 450); // after the click it may still produce
      };
      const swallowClick = (ev: MouseEvent) => {
        if (session.current !== null || s.extras.size > 0 || performance.now() < swallowUntil.current) {
          ev.stopPropagation();
          ev.preventDefault();
        }
      };
      const noScroll = (ev: TouchEvent) => {
        if (ev.cancelable) ev.preventDefault();
      };
      window.addEventListener("pointerdown", extraDown, true);
      window.addEventListener("pointerup", extraUp, true);
      window.addEventListener("pointercancel", extraUp, true);
      window.addEventListener("click", swallowClick, true);
      window.addEventListener("touchmove", noScroll, { passive: false });
      s.cleanup = () => {
        window.removeEventListener("pointerdown", extraDown, true);
        window.removeEventListener("pointerup", extraUp, true);
        window.removeEventListener("pointercancel", extraUp, true);
        window.removeEventListener("click", swallowClick, true);
        window.removeEventListener("touchmove", noScroll);
        if (cleanupRef.current === s.cleanup) cleanupRef.current = null;
      };
      cleanupRef.current = s.cleanup;
    },
    [flushKeys],
  );

  const onPointerMove = useCallback((e: PointerEvent<HTMLElement>) => {
    const s = session.current;
    if (s === null || e.pointerId !== s.id) return;
    if (s.long) return; // the menu is open: this press is not a drag
    const o = latest.current;
    const at = o.axis === "y" ? e.clientY : e.clientX;
    const amount = o.axis === "y" ? s.last - at : at - s.last;
    s.last = at;
    const isFine = e.shiftKey || s.extras.size > 0 || useFineMode.getState().on;
    setFine(isFine);
    s.d = dragMove(s.d, amount, o.spec, o.taper, { travel: o.travel(), fine: isFine });
    // Once the drag has started (past the tap slop) it is a drag: it can no longer become a long press.
    if (s.d.travelled > TAP_SLOP) s.lp?.cancel();
    else s.lp?.move(e.clientX, e.clientY);
    if (s.d.value !== s.emitted) {
      s.emitted = s.d.value;
      setLive(s.d.value);
      o.onChange?.(s.d.value);
    }
  }, []);

  const onPointerUp = useCallback((e: PointerEvent<HTMLElement>) => finish(e, false), [finish]);
  const onPointerCancel = useCallback((e: PointerEvent<HTMLElement>) => finish(e, true), [finish]);
  const onLostPointerCapture = useCallback((e: PointerEvent<HTMLElement>) => finish(e, true), [finish]);

  const onKeyDown = useCallback(
    (e: KeyboardEvent<HTMLElement>) => {
      const o = latest.current;
      if (o.disabled === true) return;
      if (e.key === "Enter") {
        e.preventDefault();
        setEntryOpen(true);
        return;
      }
      if (o.onLongPress !== undefined && isContextKey(e)) {
        e.preventDefault();
        o.onLongPress();
        return;
      }
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const kind = keyToNudge(e.key);
      if (kind === undefined) return;
      e.preventDefault();
      const base = keys.current?.value ?? o.value;
      const next = nudge(base, kind, o.spec, { fine: e.shiftKey, taper: o.taper });
      if (next === base) return;
      if (keys.current === null) o.onTouch?.(true);
      else window.clearTimeout(keys.current.timer);
      keys.current = { value: next, timer: window.setTimeout(flushKeys, KEY_COMMIT_MS) };
      setLive(next);
      o.onChange?.(next);
    },
    [flushKeys],
  );

  /** A right click, or the touch menu some browsers raise on a long press: the control's menu, not the browser's. */
  const onContextMenu = useCallback((e: { preventDefault: () => void }) => {
    if (latest.current.onLongPress === undefined) return;
    e.preventDefault();
    latest.current.onLongPress();
  }, []);

  const openEntry = useCallback(() => {
    if (latest.current.disabled !== true) setEntryOpen(true);
  }, []);
  const closeEntry = useCallback(() => setEntryOpen(false), []);
  /** A number typed (or stepped) into the entry sheet: a whole gesture in one go. */
  const setFromEntry = useCallback((value: number) => {
    const o = latest.current;
    setEntryOpen(false);
    if (value === o.value) return;
    o.onTouch?.(true);
    o.onChange?.(value);
    o.onCommit?.(value);
    o.onTouch?.(false);
  }, []);

  // A control that goes away mid-gesture must not leave the transport in "touched" mode or a nudge uncommitted.
  useEffect(
    () => () => {
      flushKeys();
      cleanupRef.current?.();
      if (session.current !== null) {
        session.current = null;
        latest.current.onTouch?.(false);
      }
    },
    [flushKeys],
  );

  return {
    /** The value to show: the live one during a gesture, else the song's. */
    shown: live ?? options.value,
    active,
    fine,
    entryOpen,
    openEntry,
    closeEntry,
    setFromEntry,
    /** Put these on the drag surface. */
    surface: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onLostPointerCapture, onContextMenu },
    /** Put these on the element with role="slider". */
    slider: { onKeyDown, onBlur: flushKeys },
  };
}
