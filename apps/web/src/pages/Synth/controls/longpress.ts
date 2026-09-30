// Long press: a press held for half a second with the pointer (nearly) still. The timing is a small
// pure object with injected timers, so tests drive it without a browser; `useLongPress` wraps it for
// an element (pads, rows) and `useValueControl` uses the same object inside a knob's own gesture.
//
//  - 500 ms (LONG_PRESS_MS) from pointer-down;
//  - cancelled by movement of more than 8 px (LONG_PRESS_SLOP), by the press ending, by the pointer being cancelled
//    (the browser took the touch for a scroll) and by a scroll event;
//  - `navigator.vibrate(10)` where the browser has it, when it fires;
//  - works with a mouse (hold the button), which is how the tests and a desktop use it.
import { useEffect, useRef, type MouseEvent, type PointerEvent } from "react";

export const LONG_PRESS_MS = 500;
export const LONG_PRESS_SLOP = 8;

export type Timers = { set: (fn: () => void, ms: number) => unknown; clear: (handle: unknown) => void };
const realTimers: Timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };

export type LongPressOptions = { ms?: number; slop?: number; timers?: Timers; vibrate?: () => void };

export type LongPress = {
  /** A press began at (x, y). Starts the clock. */
  down(x: number, y: number): void;
  /** The pointer moved: past the slop, the press is no longer a long press. */
  move(x: number, y: number): void;
  /** The press ended (or the pointer was cancelled, or the page scrolled): stops the clock. */
  cancel(): void;
  /** True once the long press has fired for this press, until the next `down`. */
  readonly fired: boolean;
  /** True while the clock is running. */
  readonly pending: boolean;
};

const buzz = () => {
  try {
    navigator.vibrate?.(10);
  } catch {
    /* a browser without vibration, or one that refuses it */
  }
};

export function createLongPress(onLong: () => void, opts: LongPressOptions = {}): LongPress {
  const ms = opts.ms ?? LONG_PRESS_MS, slop = opts.slop ?? LONG_PRESS_SLOP, timers = opts.timers ?? realTimers, vibrate = opts.vibrate ?? buzz;
  let handle: unknown;
  let pending = false, fired = false, x0 = 0, y0 = 0;
  const stop = () => {
    if (pending) timers.clear(handle);
    pending = false;
  };
  return {
    down(x, y) {
      stop();
      fired = false;
      x0 = x;
      y0 = y;
      pending = true;
      handle = timers.set(() => {
        pending = false;
        fired = true;
        vibrate();
        onLong();
      }, ms);
    },
    move(x, y) {
      if (pending && Math.hypot(x - x0, y - y0) > slop) stop();
    },
    cancel: stop,
    get fired() {
      return fired;
    },
    get pending() {
      return pending;
    },
  };
}

/** The keys that open a control's menu without a pointer: the context-menu key and Shift+F10. */
export const isContextKey = (e: { key: string; shiftKey?: boolean }): boolean => e.key === "ContextMenu" || (e.shiftKey === true && e.key === "F10");

/**
 * Handlers for any element that should open a menu on a long press, a right click or the context-menu key. A
 * touch that starts a scroll cancels it (the browser sends pointercancel, and a scroll listener backs that up).
 * `suppressClick()` tells a click handler that the press was a long one.
 */
export function useLongPress(onLong: (() => void) | undefined) {
  const latest = useRef(onLong);
  latest.current = onLong;
  const press = useRef<LongPress | null>(null);
  if (press.current === null) press.current = createLongPress(() => latest.current?.());
  useEffect(() => {
    const p = press.current!;
    const onScroll = () => p.cancel();
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      p.cancel();
    };
  }, []);
  const p = press.current;
  return {
    handlers: {
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        if (latest.current === undefined) return;
        if (e.pointerType === "mouse" && e.button !== 0) return;
        p.down(e.clientX, e.clientY);
      },
      onPointerMove: (e: PointerEvent<HTMLElement>) => p.move(e.clientX, e.clientY),
      onPointerUp: () => p.cancel(),
      onPointerCancel: () => p.cancel(),
      onPointerLeave: () => p.cancel(),
      onContextMenu: (e: MouseEvent<HTMLElement>) => {
        if (latest.current === undefined) return;
        e.preventDefault();
        if (!p.fired) latest.current();
      },
      onKeyDown: (e: { key: string; shiftKey?: boolean; preventDefault: () => void }) => {
        if (latest.current !== undefined && isContextKey(e)) {
          e.preventDefault();
          latest.current();
        }
      },
    },
    /** True if the press that is ending fired the long press: a click that follows should do nothing. */
    suppressClick: () => p.fired,
  };
}
