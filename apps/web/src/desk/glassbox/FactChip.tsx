import { openGlassbox } from "../workspace.ts";
import { StatusMark, type FindingStatus } from "./StatusMark.tsx";
import "./parts.css";

export type FactChipProps = { id: string; name: string; status?: FindingStatus; missing?: boolean; hideType?: boolean; onOpen?: (id: string) => void };
export const typeOf = (id: string): string => id.split("::")[0];
const TYPE_WORD: Record<string, string> = { param: "parameter", op: "command", labs: "LABS" };

export function FactChip({ id, name, status, missing = false, hideType = false, onOpen = openGlassbox }: FactChipProps) {
  const type = typeOf(id);
  return <button type="button" className={`glassbox-chip ${type}${missing ? " missing" : ""}`} data-node={id} data-sag-id={`c:glassbox.open:${id}`} title={id} onClick={() => onOpen(id)}>
    {status && <StatusMark status={status} />}{!hideType && <span className="glassbox-type">{TYPE_WORD[type] ?? type}</span>}<span>{name}</span>
  </button>;
}
