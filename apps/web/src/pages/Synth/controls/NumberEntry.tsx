// Number entry: the tap alternative for every knob and fader. A sheet with the control's name on
// tape, a field (focused, right-aligned, unit after it), minus and plus steppers that repeat while
// held, a Reset key and optional preset keys, then Cancel and Set.
import { useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { IconMinus, IconPlus } from "./icons.tsx";
import { Key } from "./Key.tsx";
import { entryText, formatParam, linearTaper, nudge, parseEntry, valueStep, type ParamSpec, type Taper } from "./logic.ts";
import { noteText } from "./note.ts";
import { Sheet } from "./Sheet.tsx";
import { Tape } from "./Tape.tsx";

export type EntryPreset = { label: string; value: number };

export type NumberEntryProps = {
  open: boolean;
  /** data-ctl of the control that owns this entry; parts are `<ctl>.entry.field`, `.inc`, `.dec`, `.set`, `.cancel`, `.reset`. */
  ctl: string;
  /** The name on the tape. */
  title: string;
  /** "volume", "cutoff": what is being set. */
  subtitle?: string;
  value: number;
  spec: ParamSpec;
  taper?: Taper;
  presets?: EntryPreset[];
  onSet: (value: number) => void;
  onClose: () => void;
};

const REPEAT_DELAY_MS = 400;
const REPEAT_EVERY_MS = 90;

/** Press and hold repeats; a keyboard click (detail 0) steps once. */
function useHold(step: () => void) {
  const timer = useRef(0);
  const latest = useRef(step);
  latest.current = step;
  const stop = () => {
    window.clearTimeout(timer.current);
    window.clearInterval(timer.current);
  };
  useEffect(() => stop, []);
  return {
    extra: {
      onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        stop();
        latest.current();
        timer.current = window.setTimeout(() => {
          timer.current = window.setInterval(() => latest.current(), REPEAT_EVERY_MS);
        }, REPEAT_DELAY_MS);
      },
      onPointerUp: stop,
      onPointerLeave: stop,
      onPointerCancel: stop,
      // A long press must not open the phone's context menu.
      onContextMenu: (e: MouseEvent<HTMLButtonElement>) => e.preventDefault(),
    },
    onClick: (e: MouseEvent<HTMLButtonElement>) => {
      if (e.detail === 0) latest.current();
    },
  };
}

export function NumberEntry({ open, ctl, title, subtitle, value, spec, taper: given, presets, onSet, onClose }: NumberEntryProps) {
  const taper = useMemo(() => given ?? linearTaper(spec), [given, spec]);
  const [text, setText] = useState(() => entryText(value, spec));
  const [touched, setTouched] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  // Each opening starts from the current value.
  useEffect(() => {
    if (!open) return;
    setText(entryText(value, spec));
    setTouched(false);
    const id = window.setTimeout(() => field.current?.select(), 0);
    return () => window.clearTimeout(id);
    // Only when it opens: the value must not change under the user's typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const parsed = useMemo(() => parseEntry(text, spec, taper), [text, spec, taper]);
  const current = parsed.ok ? parsed.value : value;
  const step = (dir: 1 | -1) => {
    setTouched(true);
    setText(entryText(nudge(current, dir > 0 ? "up" : "down", spec, { taper }), spec));
  };
  const up = useHold(() => step(1));
  const down = useHold(() => step(-1));
  const submit = () => {
    setTouched(true);
    if (parsed.ok) onSet(parsed.value);
  };

  const size = valueStep(spec);
  const help = size === undefined ? "Steps of a hundredth of the range." : `Steps of ${size}${spec.unit === undefined ? "" : ` ${spec.unit}`}.`;
  const all: EntryPreset[] = [{ label: `Reset ${formatParam(spec.default, spec)}`, value: spec.default }, ...(presets ?? [])];

  return (
    <Sheet open={open} onClose={onClose} label={`${title}: type a value`} ctl={`${ctl}.entry`} title={<><Tape size="m">{title}</Tape>{subtitle !== undefined && <span className="cs-entry__sub">{subtitle}</span>}</>}>
      <div className="cs-entry">
        <div className="cs-entry__row">
          <Key ctl={`${ctl}.entry.dec`} square variant="ghost" ariaLabel="Decrease" icon={<IconMinus />} extra={down.extra} onClick={down.onClick} />
          <label className="cs-entry__field">
            <span className="cs-sr">{title} value</span>
            <input
              ref={field}
              className="cs-entry__input"
              data-ctl={`${ctl}.entry.field`}
              data-autofocus=""
              value={text}
              inputMode={spec.unit === "Hz" || spec.min < 0 ? "text" : "decimal"}
              enterKeyHint="done"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              aria-invalid={touched && !parsed.ok ? true : undefined}
              onChange={(e) => {
                setText(e.target.value);
                setTouched(true);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  submit();
                }
              }}
            />
            {spec.unit !== undefined && <span className="cs-entry__unit">{spec.unit}</span>}
          </label>
          <Key ctl={`${ctl}.entry.inc`} square variant="ghost" ariaLabel="Increase" icon={<IconPlus />} extra={up.extra} onClick={up.onClick} />
        </div>
        <div className="cs-entry__presets">
          {all.map((p, i) => (
            <Key key={p.label} ctl={`${ctl}.entry.preset.${i}`} variant="ghost" label={p.label} onClick={() => { setText(entryText(p.value, spec)); setTouched(true); field.current?.focus(); }} />
          ))}
        </div>
        <p className="cs-entry__help">{help} Hold minus or plus to repeat.</p>
        {touched && !parsed.ok && (
          <p className="cs-entry__error" role="alert">
            {parsed.reason}
          </p>
        )}
        {parsed.ok && spec.unit === "Hz" && spec.note === "show" && (
          <p className="cs-entry__help" data-ctl={`${ctl}.entry.note`}>
            Nearest note: {noteText(parsed.value) ?? "—"}. You can also type a note name, like F1 or f#1.
          </p>
        )}
        {parsed.ok && parsed.clamped && (
          <p className="cs-entry__note" role="status">
            That is outside the range. It will be set to {formatParam(parsed.value, spec)}.
          </p>
        )}
        <div className="cs-entry__actions">
          <Key ctl={`${ctl}.entry.cancel`} variant="ghost" label="Cancel" onClick={onClose} />
          <Key ctl={`${ctl}.entry.set`} label="Set" disabled={!parsed.ok} onClick={submit} />
        </div>
      </div>
    </Sheet>
  );
}
