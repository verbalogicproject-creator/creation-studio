import type { SheetProps } from "../../pages/Synth/controls/Sheet.tsx";

/** The existing sheet controller supplies the content; the desk frame supplies its chrome. */
export function InlineTool({ open, children, ctl, label }: SheetProps) {
  return open ? <section data-ctl={ctl} aria-label={label}>{children}</section> : null;
}
