import "./parts.css";

export const STATUS_WORDS = {
  ESTABLISHED: "Established", DIRECTIONAL: "Directional", NOT_ESTABLISHED: "Not established",
  REFUTED: "Refuted", CONVENTION: "Convention",
} as const;
export type FindingStatus = keyof typeof STATUS_WORDS;

/** Shapes from the approved Glassbox design: status also reads without colour. */
export function StatusMark({ status }: { status: FindingStatus }) {
  return <svg className="glassbox-mark" viewBox="0 0 12 12" role="img" aria-label={STATUS_WORDS[status]}>
    {status === "ESTABLISHED" && <circle cx="6" cy="6" r="4.5" fill="var(--paper)" />}
    {status === "DIRECTIONAL" && <><circle cx="6" cy="6" r="4.5" fill="none" stroke="var(--pitch)" strokeWidth="1.5" /><path d="M6 1.5a4.5 4.5 0 0 1 0 9z" fill="var(--pitch)" /></>}
    {status === "NOT_ESTABLISHED" && <circle cx="6" cy="6" r="4.5" fill="none" stroke="var(--etched)" strokeWidth="1.5" />}
    {status === "REFUTED" && <><circle cx="6" cy="6" r="4.5" fill="none" stroke="var(--fault)" strokeWidth="1.5" /><path d="M2.8 9.2 9.2 2.8" stroke="var(--fault)" strokeWidth="1.5" /></>}
    {status === "CONVENTION" && <rect x="2" y="2" width="8" height="8" rx="1" fill="var(--pulse)" />}
  </svg>;
}
