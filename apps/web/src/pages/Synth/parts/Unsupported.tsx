// One clear screen when the browser can't run the engine, instead of a silent failure.
import { Tape } from "../controls/Tape.tsx";
import type { Missing } from "../support.ts";

export function Unsupported({ missing }: { missing: Missing[] }) {
  return (
    <section className="cs-unsupported" data-ctl="view.unsupported" role="alert" aria-label="This browser can't run the synth engine">
      <Tape size="l">Can't start the synth</Tape>
      <p>This page can't run the sound engine yet. What is missing:</p>
      <ul>
        {missing.map((m) => (
          <li key={m.id} data-ctl={`unsupported.${m.id}`}>
            <b>{m.what}</b>
            <span>{m.fix}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
