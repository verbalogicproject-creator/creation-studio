// Text entry: a bottom sheet with one field, Cancel and Set. For names (a macro, a track). The text
// counterpart of NumberEntry; Enter sets, Escape cancels.
import { useEffect, useRef, useState } from "react";
import { Key } from "./Key.tsx";
import { Sheet } from "./Sheet.tsx";
import { Tape } from "./Tape.tsx";

export type TextEntryProps = {
  open: boolean;
  /** data-ctl of the sheet; parts are `<ctl>.field`, `.set` and `.cancel`. */
  ctl: string;
  title: string;
  label?: string;
  value: string;
  maxLength?: number;
  onSet: (text: string) => void;
  onClose: () => void;
};

export function TextEntry({ open, ctl, title, label = "Name", value, maxLength = 40, onSet, onClose }: TextEntryProps) {
  const [text, setText] = useState(value);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    setText(value);
    const id = window.setTimeout(() => field.current?.select(), 0);
    return () => window.clearTimeout(id);
    // Each opening starts from the current text; typing must not be overwritten.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const ok = text.trim() !== "";
  const submit = () => {
    if (ok) onSet(text.trim());
  };
  return (
    <Sheet open={open} onClose={onClose} label={`${title}: type a name`} ctl={ctl} title={<Tape size="m">{title}</Tape>}>
      <div className="cs-entry">
        <label className="cs-entry__field">
          <span className="cs-sr">{label}</span>
          <input
            ref={field}
            className="cs-entry__input cs-entry__input--text"
            data-ctl={`${ctl}.field`}
            data-autofocus=""
            value={text}
            maxLength={maxLength}
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="done"
            aria-invalid={!ok ? true : undefined}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                submit();
              }
            }}
          />
        </label>
        <div className="cs-entry__actions">
          <Key ctl={`${ctl}.cancel`} variant="ghost" label="Cancel" onClick={onClose} />
          <Key ctl={`${ctl}.set`} label="Set" disabled={!ok} onClick={submit} />
        </div>
      </div>
    </Sheet>
  );
}
