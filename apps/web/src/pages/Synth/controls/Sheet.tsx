// A bottom sheet over a 62 % scrim: grab handle, close key, focus moved in on open and back on
// close, Escape closes, Tab stays inside. Sheets never stack: if one is opened over another only
// the top one answers Escape.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { IconClose } from "./icons.tsx";
import { Key } from "./Key.tsx";

/** Sheets render inside the Synth tab's frame, so they inherit its type and colours. They go to the document the sheet is drawn in:
 *  the desk can show a window in its own popup (Detach), whose document is not the page's. */
const portalRoot = (doc: Document): HTMLElement => doc.querySelector<HTMLElement>(".cs-app") ?? doc.body;

const open$: symbol[] = [];

/** How far the on-screen keyboard (or anything else) covers the bottom of the layout viewport, so a sheet can sit above it. */
function useKeyboardInset(active: boolean): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!active || vv === null) return;
    const update = () => setInset(vv.scale > 1.01 ? 0 : Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)));
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, [active]);
  return inset;
}

export type SheetProps = {
  open: boolean;
  onClose: () => void;
  /** Spoken name of the dialog. */
  label: string;
  /** data-ctl of the sheet; its parts are `<ctl>.close` and `<ctl>.scrim`. */
  ctl: string;
  title?: ReactNode;
  tall?: boolean;
  children: ReactNode;
};

export function Sheet({ open, onClose, label, ctl, title, tall = false, children }: SheetProps) {
  const panel = useRef<HTMLDivElement>(null);
  // An empty marker in place tells which document the sheet belongs to.
  const [doc, setDoc] = useState<Document>();
  const marker = useCallback((el: HTMLElement | null) => { if (el) setDoc(el.ownerDocument); }, []);
  const close = useRef(onClose);
  close.current = onClose;
  const inset = useKeyboardInset(open);

  useEffect(() => {
    if (!open || !doc) return;
    const me = Symbol("sheet");
    open$.push(me);
    const d = doc;
    const opener = d.activeElement !== null && "focus" in d.activeElement ? d.activeElement as HTMLElement : null;
    const el = panel.current;
    const first = el?.querySelector<HTMLElement>("[data-autofocus]") ?? el?.querySelector<HTMLElement>("input, button:not([disabled]), [tabindex='0']");
    (first ?? el)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (open$.at(-1) !== me) return;
      if (e.key === "Escape") {
        e.preventDefault();
        close.current();
        return;
      }
      if (e.key !== "Tab" || el === null) return;
      const focusable = [...el.querySelectorAll<HTMLElement>("button:not([disabled]), input, [tabindex='0']")].filter((x) => x.offsetParent !== null);
      const a = focusable[0], z = focusable[focusable.length - 1];
      if (a === undefined || z === undefined) return;
      if (e.shiftKey && d.activeElement === a) {
        e.preventDefault();
        z.focus();
      } else if (!e.shiftKey && d.activeElement === z) {
        e.preventDefault();
        a.focus();
      }
    };
    d.addEventListener("keydown", onKey, true);
    return () => {
      d.removeEventListener("keydown", onKey, true);
      const at = open$.indexOf(me);
      if (at >= 0) open$.splice(at, 1);
      if (opener?.isConnected === true) opener.focus();
    };
  }, [open, doc]);

  if (!open) return null;
  return <>
    <span ref={marker} hidden />
    {doc && createPortal(
    <>
      <div className="cs-scrim" data-ctl={`${ctl}.scrim`} onClick={onClose} />
      <div ref={panel} className={`cs-sheet${tall ? " cs-sheet--tall" : ""}`} style={inset > 0 ? { bottom: inset } : undefined} role="dialog" aria-modal="true" aria-label={label} data-ctl={ctl} tabIndex={-1}>
        <div className="cs-sheet__grab" aria-hidden="true" />
        <div className="cs-sheet__head">
          <div className="cs-sheet__title">{title}</div>
          <Key ctl={`${ctl}.close`} square variant="ghost" ariaLabel="Close" icon={<IconClose />} onClick={onClose} />
        </div>
        <div className="cs-sheet__body">{children}</div>
      </div>
    </>,
    portalRoot(doc),
  )}
  </>;
}
