// Wiring mode on the page (task B18; the model is wire.ts): the wrapper that makes a control wirable, the handler that turns a tap into a mark while wiring is
// on, the Wire key for the nav, and the bar that says what the mode does.
//
// <Wire target> wraps ONE control in a `display: contents` element, so it takes no part in the layout: the control keeps its place and size. The wrapper carries
// the target (data-wire) only when the picker lists that parameter (isLegalTarget), and `data-marked` while it is marked. The socket mark is CSS on the control's
// own box (synth.css, `body.cs-wiring`): a ring when free, a filled ring with a check when marked, in a colour of its own: never colour alone.
import type { ConnectionTarget } from "@creation-studio/synth";
import { useEffect, useMemo, type ReactNode } from "react";
import { sourceName, targetKey } from "../bay.ts";
import { IconSocket } from "../controls/icons.tsx";
import { Key } from "../controls/Key.tsx";
import { useModules } from "../modules.ts";
import { synthStore, useSynth } from "../store.ts";
import { announce, clearMarks, connectCommands, isLegalTarget, marksOf, setWiring, storedMarks, toggleMark, useWire } from "../wire.ts";

/** Wrap a control that drives (or is driven as) the parameter `target`. Without a legal target it is only a transparent wrapper. */
export function Wire({ target, children }: { target: ConnectionTarget; children: ReactNode }) {
  const song = useSynth((s) => s.song);
  useModules((s) => s.facts); // the picker's lists grow when descriptors load
  const key = targetKey(target);
  const legal = isLegalTarget(song, target);
  const marked = useWire((s) => (s.marks[song.id] ?? storedMarks(song.id)).some((m) => targetKey(m) === key));
  const attrs = legal ? { "data-wire": JSON.stringify(target), ...(marked ? { "data-marked": "true" } : {}) } : {};
  return (
    <div className="cs-wire" {...attrs}>
      {children}
    </div>
  );
}

// Everything a finger or a key can do to a control, which wiring mode swallows on a wired control (the tap that becomes a mark is the `click`).
const SWALLOW = ["pointerdown", "pointermove", "pointerup", "pointercancel", "mousedown", "mouseup", "touchstart", "touchend", "dblclick", "contextmenu"] as const;
const EDIT_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown", "Delete", "Backspace"]);

const wiredAt = (e: Event): HTMLElement | null => (e.target instanceof Element ? e.target.closest<HTMLElement>(".cs-wire[data-wire]") : null);

/** A tap on a wired control while wiring is on: tap-tap connect when a source is chosen, else mark or unmark. */
export function tapWired(raw: string) {
  let target: ConnectionTarget;
  try {
    target = JSON.parse(raw) as ConnectionTarget;
  } catch {
    return;
  }
  const song = synthStore.getState().song;
  const source = useWire.getState().source;
  if (source === undefined) {
    toggleMark(song, target);
    return;
  }
  const r = connectCommands(song, source, target, sourceName(song, source));
  if ("problem" in r) return announce(r.problem);
  if (synthStore.getState().edit(`Cable ${r.text}`, r.commands)) announce(r.text, true);
}

/** Mounted once on the page. While wiring is on: the body class that draws the sockets, and the capture handler on the document. */
export function WireHost() {
  const on = useWire((s) => s.on);
  useEffect(() => {
    if (!on) return;
    document.body.classList.add("cs-wiring");
    const swallow = (e: Event) => {
      if (wiredAt(e) !== null) e.stopPropagation();
    };
    const click = (e: Event) => {
      const w = wiredAt(e);
      if (w === null) return;
      e.stopPropagation();
      e.preventDefault();
      tapWired(w.dataset.wire ?? "");
    };
    const key = (e: KeyboardEvent) => {
      const w = wiredAt(e);
      if (w === null) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        e.stopPropagation();
        if (e.type === "keydown") tapWired(w.dataset.wire ?? "");
      } else if (EDIT_KEYS.has(e.key)) e.stopPropagation();
    };
    for (const t of SWALLOW) document.addEventListener(t, swallow, true);
    document.addEventListener("click", click, true);
    document.addEventListener("keydown", key, true);
    document.addEventListener("keyup", key, true);
    return () => {
      document.body.classList.remove("cs-wiring");
      for (const t of SWALLOW) document.removeEventListener(t, swallow, true);
      document.removeEventListener("click", click, true);
      document.removeEventListener("keydown", key, true);
      document.removeEventListener("keyup", key, true);
    };
  }, [on]);
  return null;
}

/** The marks of the live song, as a count (a mark with no target left is not counted). */
export function useMarkCount(): number {
  const song = useSynth((s) => s.song);
  useModules((s) => s.facts);
  const stored = useWire((s) => s.marks[song.id] ?? storedMarks(song.id));
  return useMemo(() => marksOf(song).length, [song, stored]);
}

/** The Wire key of the nav: on or off, with the count of marks ("Wire · 3"). */
export function WireKey() {
  const on = useWire((s) => s.on);
  const n = useMarkCount();
  return (
    <button type="button" className={`cs-nv cs-nv--wire${on ? " is-on" : ""}`} data-ctl="wire.toggle" aria-pressed={on} aria-label={`Wiring mode ${on ? "on" : "off"}${n > 0 ? `, ${n} marked` : ""}`} onClick={() => setWiring(!on)}>
      <IconSocket />
      <span>Wire</span>
      {n > 0 && (
        <b className="cs-nv__count" data-ctl="wire.count" aria-hidden="true">
          {n}
        </b>
      )}
    </button>
  );
}

/** At the top of the view while wiring is on: what the mode does, the count, Clear marks, Done; the chosen source for tap-tap; the toast of the last cable with Undo. */
export function WireBar() {
  const on = useWire((s) => s.on);
  const source = useWire((s) => s.source);
  const toast = useWire((s) => s.toast);
  const n = useMarkCount();
  const songId = useSynth((s) => s.song.id);
  const from = useSynth((s) => (source === undefined ? undefined : sourceName(s.song, source)));
  useEffect(() => {
    if (toast === undefined) return;
    const id = toast.id;
    const t = window.setTimeout(() => {
      if (useWire.getState().toast?.id === id) useWire.setState({ toast: undefined });
    }, 6000);
    return () => window.clearTimeout(t);
  }, [toast]);
  if (!on && toast === undefined) return null;
  return (
    <div className="cs-wirebar" data-ctl="wire.bar">
      {on && (
        <div className="cs-wirebar__row">
          <p className="cs-wirebar__hint" data-ctl="wire.hint">
            {source === undefined
              ? `Wiring: tap a control to mark it for a connection. Dragging does nothing here, so a mark is never an accidental edit. ${n} marked.`
              : `From ${from}: tap a parameter, here or in the Marked list, to cable it at once.`}
          </p>
          {source !== undefined && <Key ctl="wire.source.stop" label="Stop" onClick={() => useWire.setState({ source: undefined })} />}
          {n > 0 && <Key ctl="wire.clear" variant="ghost" label={`Clear marks · ${n}`} onClick={() => clearMarks(songId)} />}
          <Key ctl="wire.done" label="Done" onClick={() => setWiring(false)} />
        </div>
      )}
      {toast !== undefined && (
        <div className="cs-wirebar__toast" role="status" data-ctl="wire.toast">
          <span>{toast.text}</span>
          {toast.undoable && <Key ctl="wire.toast.undo" label="Undo" onClick={() => { synthStore.getState().undo(); useWire.setState({ toast: undefined }); }} />}
        </div>
      )}
    </div>
  );
}
