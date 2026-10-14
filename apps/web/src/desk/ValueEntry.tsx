import { useState } from "react";
import { commitValue, useValueEntry } from "./paramVerbs.ts";

/** "Type a value" for the parameter a right-click named: a small form over the desk, committed as one edit. */
export function ValueEntry() {
  const ref = useValueEntry((s) => s.ref);
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string>();
  if (!ref) return null;
  const spec = ref.spec.params.find((p) => p.name === ref.param)!;
  const label = spec.label ?? spec.name;
  const close = () => { useValueEntry.setState({ ref: undefined }); setText(""); setProblem(undefined); };
  return <div className="desk-overlay"><form className="desk-palette" role="dialog" aria-modal="true" aria-label={`Type a value for ${label}`} onSubmit={(e) => {
    e.preventDefault();
    commitValue(ref, Number(text)).then(close, (error: unknown) => setProblem(error instanceof Error ? error.message : String(error)));
  }} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") close(); }}>
    <label htmlFor="desk-value-entry">{ref.spec.name}: {label}{spec.unit ? ` (${spec.unit})` : ""}, from {spec.min} to {spec.max}</label>
    <input autoFocus id="desk-value-entry" inputMode="decimal" required value={text} onChange={(e) => setText(e.target.value)} />
    {problem && <p role="alert">{problem}</p>}
    <button type="submit">Set value</button><button type="button" onClick={close}>Cancel</button>
  </form></div>;
}
