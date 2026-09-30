// The context sheet (design spec 19, "the sheet from a held knob"): one component for every target. The caller
// gives the items; every item is a Key (44 px or more) with a title and, where useful, a line of explanation.
// An item can open a sub-list ("Copy to pad…"), be disabled with its reason shown in words (never a silent dead
// tap), carry a chip ("On PC"), or be dangerous. Opened by a long press, a right click, or the context-menu key /
// Shift+F10 on a focused control (the tap alternative for the long press).
import { useEffect, useState, type ReactNode } from "react";
import { IconBack } from "./icons.tsx";
import { Key } from "./Key.tsx";
import { Sheet } from "./Sheet.tsx";
import { Tape } from "./Tape.tsx";

export type CtxItem = {
  id: string;
  label: string;
  /** One line of explanation under the label. */
  hint?: string;
  disabled?: boolean;
  /** Why an item is disabled; shown in its place of the hint. */
  reason?: string;
  danger?: boolean;
  /** A small chip after the label ("On PC"). */
  chip?: string;
  /** A toggle: lit when true. */
  pressed?: boolean;
  /** Leave the sheet open after the item runs. */
  keepOpen?: boolean;
  onSelect?: () => void;
  /** A sub-list: choosing the item shows these instead. */
  children?: CtxItem[];
};

export type ContextSheetProps = {
  open: boolean;
  onClose: () => void;
  /** data-ctl of the sheet; items are `<ctl>.item.<id>`, the back key `<ctl>.back`. */
  ctl: string;
  title: ReactNode;
  subtitle?: string;
  items: CtxItem[];
};

/** The items that are not disabled and have something to do (for tests and for the keyboard's first focus). */
export const runnable = (items: readonly CtxItem[]): CtxItem[] => items.filter((i) => i.disabled !== true && (i.onSelect !== undefined || i.children !== undefined));

/** The list inside the sheet, as a plain function of its props (so it renders in a test). `sub` is the open sub-list's parent item. */
export function ContextList({ ctl, items, sub, onSub, onClose }: { ctl: string; items: CtxItem[]; sub: CtxItem | undefined; onSub: (item: CtxItem | undefined) => void; onClose: () => void }) {
  const shown = sub?.children ?? items;
  return (
    <ul className="cs-ctx" role="menu" aria-label={sub?.label ?? "Actions"}>
      {sub !== undefined && (
        <li role="none">
          <Key ctl={`${ctl}.back`} variant="ghost" icon={<IconBack />} label="Back" className="cs-ctx__key" onClick={() => onSub(undefined)} />
        </li>
      )}
      {shown.map((it) => {
        const words = it.disabled === true && it.reason !== undefined ? it.reason : it.hint;
        return (
          <li key={it.id} role="none">
            <Key
              ctl={`${ctl}.item.${it.id}`}
              variant={it.danger === true ? "danger" : "default"}
              toggle={it.pressed !== undefined}
              on={it.pressed === true}
              disabled={it.disabled === true}
              className={`cs-ctx__key${it.danger === true ? " cs-ctx__key--danger" : ""}`}
              ariaLabel={it.disabled === true && it.reason !== undefined ? `${it.label}. ${it.reason}` : undefined}
              onClick={() => {
                if (it.children !== undefined) {
                  onSub(it);
                  return;
                }
                it.onSelect?.();
                if (it.keepOpen !== true) onClose();
              }}
              label={
                <span className="cs-ctx__text">
                  <span className="cs-ctx__label">
                    {it.label}
                    {it.children !== undefined ? " …" : ""}
                    {it.chip !== undefined && <span className="cs-chip">{it.chip}</span>}
                  </span>
                  {words !== undefined && <span className="cs-ctx__hint">{words}</span>}
                </span>
              }
            />
          </li>
        );
      })}
    </ul>
  );
}

export function ContextSheet({ open, onClose, ctl, title, subtitle, items }: ContextSheetProps) {
  const [sub, setSub] = useState<CtxItem | undefined>(undefined);
  useEffect(() => {
    if (!open) setSub(undefined);
  }, [open]);
  return (
    <Sheet open={open} onClose={onClose} label={`Menu: ${sub?.label ?? (typeof title === "string" ? title : "")}`} ctl={ctl} title={<>{typeof title === "string" ? <Tape size="m">{title}</Tape> : title}{subtitle !== undefined && <span className="cs-entry__sub">{sub?.label ?? subtitle}</span>}</>}>
      <ContextList ctl={ctl} items={items} sub={sub} onSub={setSub} onClose={onClose} />
    </Sheet>
  );
}
