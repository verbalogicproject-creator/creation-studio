// The control bench: every primitive in its states, on local values (nothing here touches the
// song or the engine), so the primitives can be looked at and tried without a channel. It sits at
// the bottom of the Dev panel. The meter is fed by a made-up signal that clips now and then.
import { useState } from "react";
import { Fader } from "../controls/Fader.tsx";
import { Key } from "../controls/Key.tsx";
import { Knob } from "../controls/Knob.tsx";
import type { ParamSpec } from "../controls/logic.ts";
import type { MeterRead } from "../controls/Meter.tsx";
import { Tape } from "../controls/Tape.tsx";
import { IconWarn } from "../controls/icons.tsx";
import { VOLUME_DB } from "../params.ts";

const CUTOFF: ParamSpec = { min: 40, max: 8000, unit: "Hz", default: 800 };
const AMOUNT: ParamSpec = { min: 0, max: 100, unit: "%", default: 35 };
const VOICES: ParamSpec = { min: 1, max: 16, integer: true, default: 8 };

const fakeMeter: MeterRead = () => {
  const t = performance.now() / 1000;
  const hit = Math.sin(t * 0.25) > 0.985 ? 1.4 : 1;
  return [Math.abs(0.55 + 0.4 * Math.sin(t * 2.1) * Math.sin(t * 0.37)) * hit, Math.abs(0.5 + 0.4 * Math.sin(t * 1.7 + 1))];
};

export function Bench() {
  const [cutoff, setCutoff] = useState(1200);
  const [amount, setAmount] = useState(35);
  const [voices, setVoices] = useState(8);
  const [db, setDb] = useState(-6);
  const [mini, setMini] = useState(-3);
  const [on, setOn] = useState(true);
  return (
    <div className="cs-bench" data-ctl="bench">
      <h3 className="cs-h2">Keys</h3>
      <div className="cs-bench__row">
        <Key ctl="bench.key.default" label="Key" />
        <Key ctl="bench.key.toggle" toggle on={on} label="Toggle" onClick={() => setOn(!on)} />
        <Key ctl="bench.key.disabled" disabled label="Disabled" />
        <Key ctl="bench.key.danger" variant="danger" label="Panic" />
        <Key ctl="bench.key.amber" variant="amber" icon={<IconWarn />} label={"Lost ×2"} />
        <Key ctl="bench.key.rec" toggle lamp="tally" on label="Rec" />
      </div>
      <h3 className="cs-h2">Tape</h3>
      <div className="cs-bench__row">
        <Tape size="s">Small</Tape>
        <Tape size="m" tilt={2}>
          Medium
        </Tape>
        <Tape size="l">Large</Tape>
      </div>
      <h3 className="cs-h2">Knobs</h3>
      <div className="cs-bench__row">
        <Knob ctl="bench.knob.sm" label="Cutoff" size="sm" value={cutoff} spec={CUTOFF} onChange={setCutoff} onCommit={setCutoff} />
        <Knob ctl="bench.knob.md" label="Amount" size="md" value={amount} spec={AMOUNT} onChange={setAmount} onCommit={setAmount} />
        <Knob ctl="bench.knob.lg" label="Voices" size="lg" value={voices} spec={VOICES} onChange={setVoices} onCommit={setVoices} />
      </div>
      <div className="cs-bench__row">
        <Knob ctl="bench.knob.mod" label="Modulated" size="md" value={cutoff} spec={CUTOFF} modulation={{ min: 500, max: 3000, live: 1800 }} onChange={setCutoff} onCommit={setCutoff} />
        <Knob ctl="bench.knob.auto" label="Automated" size="md" value={amount} spec={AMOUNT} automated onChange={setAmount} onCommit={setAmount} />
        <Knob ctl="bench.knob.off" label="Disabled" size="md" value={amount} spec={AMOUNT} disabled />
      </div>
      <h3 className="cs-h2">Faders</h3>
      <div className="cs-bench__row cs-bench__row--faders">
        <Fader ctl="bench.fader.meter" label="Volume with meter" cap="yellow" value={db} spec={VOLUME_DB} height={190} meter={fakeMeter} onChange={setDb} onCommit={setDb} />
        <Fader ctl="bench.fader.plain" label="Volume plain" cap="blue" value={db} spec={VOLUME_DB} height={190} onChange={setDb} onCommit={setDb} />
        <Fader ctl="bench.fader.off" label="Volume disabled" cap="red" value={0} spec={VOLUME_DB} height={190} disabled meter={() => null} />
        <div className="cs-bench__mini">
          <Fader ctl="bench.fader.mini" label="Mini fader" orientation="horizontal" cap="green" value={mini} spec={VOLUME_DB} onChange={setMini} onCommit={setMini} />
          <Fader ctl="bench.fader.mini.auto" label="Mini fader automated" orientation="horizontal" cap="white" value={0} spec={VOLUME_DB} automated onChange={() => undefined} />
        </div>
      </div>
    </div>
  );
}
