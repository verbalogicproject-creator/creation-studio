import { sagIds } from "../../../desk/sag/ids.ts";
import { COMMANDS } from "../../../desk/registry.ts";
// The aluminium console key. Plain keys press in 2 px; toggle keys have a lamp (lit = on, and the
// key stays pressed in), so state is never colour alone. Variants: `danger` is Panic (a tally
// outline on a dark key), `amber` is the Lost key, `ghost` is a flat dark key for the header.
import type { ButtonHTMLAttributes, MouseEvent, ReactNode } from "react";

export type KeyProps = {
  /** Stable id for tests and tooling: data-ctl. */
  ctl: string;
  sagId?: string;
  label?: ReactNode;
  icon?: ReactNode;
  /** Needed when the key has only an icon. */
  ariaLabel?: string;
  variant?: "default" | "ghost" | "danger" | "amber";
  /** A toggle: shows a lamp and aria-pressed. */
  toggle?: boolean;
  on?: boolean;
  /** The lamp's colour when lit. Record uses tally. */
  lamp?: "amber" | "tally";
  /** The lit body colour for Mute (yellow) and Solo (white). */
  tone?: "yellow" | "white";
  /** 44 x 44 icon key. */
  square?: boolean;
  disabled?: boolean;
  title?: string;
  className?: string;
  onClick?: (e: MouseEvent<HTMLButtonElement>) => void;
  /** Extra button attributes, for press-and-hold (pointer handlers). */
  extra?: ButtonHTMLAttributes<HTMLButtonElement>;
  children?: ReactNode;
};

export function Key({ sagId, ctl, label, icon, ariaLabel, variant = "default", toggle = false, on = false, lamp = "amber", tone, square = false, disabled = false, title, className, onClick, extra, children }: KeyProps) {
  const classes = ["cs-key", `cs-key--${variant}`, square ? "cs-key--sq" : "", toggle ? "cs-key--toggle" : "", toggle && on ? "is-on" : "", toggle && lamp === "tally" ? "cs-key--rec" : "", className ?? ""].filter(Boolean).join(" ");
  return (
    <button {...extra} type="button" className={classes} data-ctl={ctl} data-sag-id={sagId ?? (COMMANDS.some((c) => c.id === ctl) ? sagIds.command(ctl) : undefined)} data-tone={tone} aria-label={ariaLabel} aria-pressed={toggle ? on : undefined} disabled={disabled} title={title} onClick={onClick}>
      {toggle && <i className="cs-key__lamp" aria-hidden="true" />}
      {icon}
      {label !== undefined && <span className="cs-key__label">{label}</span>}
      {children}
    </button>
  );
}
