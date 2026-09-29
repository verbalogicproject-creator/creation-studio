// The masking-tape label, written in marker. Three sizes (11, 14 and 18 px). As a button it is the
// value tape of a knob or fader: tapping it opens number entry.
import type { ReactNode } from "react";

export type TapeProps = {
  size?: "s" | "m" | "l";
  /** Alternate tilt, so a row of tapes doesn't look printed. */
  tilt?: 1 | 2;
  /** data-ctl, for the button form. */
  ctl?: string;
  onClick?: () => void;
  ariaLabel?: string;
  title?: string;
  /** Grown and outlined while its control is dragged. */
  pressed?: boolean;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
};

export function Tape({ size = "m", tilt = 1, ctl, onClick, ariaLabel, title, pressed = false, disabled = false, className, children }: TapeProps) {
  const classes = ["cs-tape", `cs-tape--${size}`, tilt === 2 ? "cs-tape--r2" : "", pressed ? "is-pressed" : "", className ?? ""].filter(Boolean).join(" ");
  if (onClick === undefined) {
    return (
      <span className={classes} data-ctl={ctl} title={title}>
        {children}
      </span>
    );
  }
  return (
    <button type="button" className={`${classes} cs-tape--button`} data-ctl={ctl} data-tape="" aria-label={ariaLabel} title={title} disabled={disabled} onClick={onClick}>
      {children}
    </button>
  );
}
