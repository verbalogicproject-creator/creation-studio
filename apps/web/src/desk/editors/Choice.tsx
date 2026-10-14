import { Children, isValidElement, useId, useRef, useState, type ChangeEvent, type ReactNode, type SelectHTMLAttributes } from "react";
import { isDeskCommandKey } from "./keys.ts";

type Option = { value: string; label: ReactNode; disabled: boolean };
export function choiceOptions(children: ReactNode): Option[] {
  return Children.toArray(children).flatMap((child) => {
    if (!isValidElement<{ value?: string | number; children?: ReactNode; disabled?: boolean }>(child)) return [];
    if (child.type !== "option") return choiceOptions(child.props.children);
    return [{ value: String(child.props.value ?? ""), label: child.props.children, disabled: child.props.disabled === true }];
  });
}

/** Reuses the editors' option data and value handlers without a native select on the desk. */
export function Choice(props: SelectHTMLAttributes<HTMLSelectElement>) {
  const { children, value, disabled, onChange } = props;
  const options = choiceOptions(children), selected = options.find((option) => option.value === String(value ?? ""));
  const [open, setOpen] = useState(false);
  const id = useId(), root = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null);
  const pick = (next: string) => {
    // Existing select handlers read target.value only. No synthetic DOM element is constructed.
    onChange?.({ target: { value: next }, currentTarget: { value: next } } as ChangeEvent<HTMLSelectElement>);
    setOpen(false); trigger.current?.focus();
  };
  return <div ref={root} className="desk-editor-choice" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }} onKeyDown={(event) => {
    if (isDeskCommandKey(event)) return;
    if (event.key === "Escape" && open) { event.preventDefault(); event.stopPropagation(); setOpen(false); trigger.current?.focus(); }
    if (!open && ["ArrowDown", "ArrowUp"].includes(event.key)) { event.preventDefault(); event.stopPropagation(); setOpen(true); return; }
    if (!open || !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault(); event.stopPropagation();
    const buttons = [...(root.current?.querySelectorAll<HTMLButtonElement>('[role="option"]:not([disabled])') ?? [])];
    const at = buttons.findIndex((button) => button === event.target);
    const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : (at + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next]?.focus();
  }}>
    <button ref={trigger} type="button" disabled={disabled} aria-label={props["aria-label"]} aria-haspopup="listbox" aria-expanded={open} aria-controls={id} data-sag-id={(props as { "data-sag-id"?: string })["data-sag-id"]} data-ctl={(props as { "data-ctl"?: string })["data-ctl"]} onClick={() => setOpen(!open)}>{selected?.label ?? "Choose…"}</button>
    {open && <div id={id} className="desk-editor-options" role="listbox" aria-label={props["aria-label"]}>
      {options.map((option) => <button key={option.value} type="button" data-sag-id={(props as { "data-sag-id"?: string })["data-sag-id"] ? `${(props as { "data-sag-id"?: string })["data-sag-id"]}.option.${encodeURIComponent(option.value)}` : undefined} role="option" aria-selected={option.value === String(value)} disabled={option.disabled} onClick={() => pick(option.value)}>{option.label}</button>)}
    </div>}
  </div>;
}
