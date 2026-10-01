// A stepper for a stepped parameter with many named values (a note value: "1/8 dotted"): a minus key, the current name, a plus key. Eleven segmented keys wrap
// over several lines on a 360 px phone; this stays one line, keeps both keys at 44 px, and never wraps past the ends (a note value is not a circle).
import { Key } from "./Key.tsx";

export type StepperProps = {
  /** data-ctl of the group; the keys are `<ctl>.minus` and `<ctl>.plus`, the name `<ctl>.value`. */
  ctl: string;
  label: string;
  /** The name of each value, from `min` up. */
  names: readonly string[];
  value: number;
  min?: number;
  onChange: (value: number) => void;
};

export function Stepper({ ctl, label, names, value, min = 0, onChange }: StepperProps) {
  const at = Math.min(names.length - 1, Math.max(0, Math.round(value) - min));
  const name = names[at] ?? "—";
  return (
    <div className="cs-stepper" role="group" aria-label={label} data-ctl={ctl}>
      <span className="cs-knob__name">{label}</span>
      <div className="cs-stepper__row">
        <Key ctl={`${ctl}.minus`} square label="−" ariaLabel={`${label}: the one before ${name}`} disabled={at <= 0} onClick={() => onChange(min + at - 1)} />
        <span className="cs-stepper__value" data-ctl={`${ctl}.value`} role="status" aria-live="polite">
          {name}
        </span>
        <Key ctl={`${ctl}.plus`} square label="+" ariaLabel={`${label}: the one after ${name}`} disabled={at >= names.length - 1} onClick={() => onChange(min + at + 1)} />
      </div>
    </div>
  );
}
