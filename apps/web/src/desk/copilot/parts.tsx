// SG-UI-a owns the shared Glassbox parts. Until that lane lands, this module keeps the Copilot
// independently buildable with the same public props and desk-token rendering.
import type { ComponentType, ReactNode } from "react";

export type FindingStatus = "ESTABLISHED" | "DIRECTIONAL" | "NOT_ESTABLISHED" | "REFUTED" | "CONVENTION";
type MarkProps = { status: FindingStatus };
type ChipProps = { id: string; name: string; status?: FindingStatus; missing?: boolean; hideType?: boolean; onOpen?: (id: string) => void };

const found = import.meta.glob("../glassbox/*.{ts,tsx}", { eager: true }) as Record<string, Record<string, unknown>>;
const fromGlassbox = <T,>(name: string): T | undefined => Object.values(found).map((module) => module[name]).find((value) => typeof value === "function") as T | undefined;

const WORDS: Record<FindingStatus, string> = {
  ESTABLISHED: "Established", DIRECTIONAL: "Directional", NOT_ESTABLISHED: "Not established", REFUTED: "Refuted", CONVENTION: "Convention",
};
const SHAPES: Record<FindingStatus, ReactNode> = {
  ESTABLISHED: <circle cx="6" cy="6" r="4.5" fill="var(--paper)" />,
  DIRECTIONAL: <><circle cx="6" cy="6" r="4.5" fill="none" stroke="var(--pitch)" strokeWidth="1.5" /><path d="M6 1.5a4.5 4.5 0 0 1 0 9z" fill="var(--pitch)" /></>,
  NOT_ESTABLISHED: <circle cx="6" cy="6" r="4.5" fill="none" stroke="var(--etched)" strokeWidth="1.5" />,
  REFUTED: <><circle cx="6" cy="6" r="4.5" fill="none" stroke="var(--fault)" strokeWidth="1.5" /><path d="M2.8 9.2 9.2 2.8" stroke="var(--fault)" strokeWidth="1.5" /></>,
  CONVENTION: <rect x="2" y="2" width="8" height="8" rx="1" fill="var(--pulse)" />,
};
function LocalMark({ status }: MarkProps) {
  return <svg className="desk-copilot-mark" viewBox="0 0 12 12" role="img" aria-label={WORDS[status]}>{SHAPES[status]}</svg>;
}
const TYPE_WORD: Record<string, string> = { module: "module", param: "parameter", port: "port", op: "command", finding: "finding", window: "window", labs: "LABS" };
function LocalChip({ id, name, status, missing, hideType, onOpen }: ChipProps) {
  const type = id.split("::")[0] ?? "";
  return <button type="button" className={`desk-copilot-chip ${type}${missing ? " missing" : ""}`} title={id} data-node={id} onClick={() => onOpen?.(id)}>
    {status && <LocalMark status={status} />}{!hideType && <span className="t">{TYPE_WORD[type] ?? type}</span>}<span>{name}</span>
  </button>;
}

export const StatusMark: ComponentType<MarkProps> = fromGlassbox<ComponentType<MarkProps>>("StatusMark") ?? LocalMark;
export const FactChip: ComponentType<ChipProps> = fromGlassbox<ComponentType<ChipProps>>("FactChip") ?? LocalChip;
export const openGlassbox = (id: string): void => { fromGlassbox<(id: string) => void>("openGlassbox")?.(id); };
