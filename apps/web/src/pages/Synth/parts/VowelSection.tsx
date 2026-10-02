// The Vowel effect in the Track FX sheet (task B15): its knobs (the plates of VOWEL_LAYOUT) and the three-letter picker.
//
// The picker: three rows of keys (start W, Y; vowel A E I O U; ending none, W, Y), a step (1/8, 1/16, 1/12), the table and the glide (the two
// ear questions, kept as keys until the user answers), the word as text, and Write / Bend / Remove. Write is ONE envelope (vowel.ts): it
// makes or updates the track's note-clock shape and its two cables. Nothing here sounds until the Vowel module exists in the engine.
//
// The effect is offered ("Add Vowel") only when the module is installed: its descriptor loads (`/wam/vowel/descriptor.json`), or a test passes it.
import { useMemo, useState } from "react";
import { Key } from "../controls/Key.tsx";
import { Tape } from "../controls/Tape.tsx";
import { buildPanel, VOWEL_LAYOUT } from "../layouts.ts";
import { useModules, type ModuleFacts } from "../modules.ts";
import { synthStore, useSynth } from "../store.ts";
import {
  DEFAULT_GLIDE, DEFAULT_START, DEFAULT_TABLE, ENDING_LETTERS, START_LETTERS, STEP_NAMES, wordText,
  type EndingLetter, type Glide, type StartLetter, type StepName,
} from "../syllable.ts";
import { VOWEL_LETTERS, VOWEL_MODULE, VOWEL_TABLE_NAMES, type VowelLetter, type VowelTable } from "../vowelseam.ts";
import { addVowelCommand, parseWord, removeWordCommands, syllableShapeOf, trackHasNotes, vowelNodeOf, writeWordCommands } from "../vowel.ts";
import { FxKnob, InsertToggle } from "./FxControls.tsx";
import { ShapeEditor } from "./ShapeEditor.tsx";

const ENDING_LABEL: Record<EndingLetter, string> = { none: "None", w: "W", y: "Y" };

/** A row of keys where exactly one is lit. */
function Row<T extends string>({ ctl, label, values, value, text, onPick }: { ctl: string; label: string; values: readonly T[]; value: T; text: (v: T) => string; onPick: (v: T) => void }) {
  return (
    <div className="cs-fx__row cs-vowel__row" role="group" aria-label={label}>
      <span className="cs-lbl">{label}</span>
      {values.map((v) => (
        <Key key={v} ctl={`${ctl}.${v}`} toggle on={value === v} label={text(v)} ariaLabel={`${label} ${text(v)}`} onClick={() => onPick(v)} />
      ))}
    </div>
  );
}

/** The picker and its buttons, for the Vowel node `node` on a track. */
export function SyllablePicker({ channelId, node }: { channelId: string; node: string }) {
  const shape = useSynth((s) => syllableShapeOf(s.song, channelId, node));
  const hasNotes = useSynth((s) => trackHasNotes(s.song, channelId));
  const written = useMemo(() => (shape === undefined ? undefined : parseWord(shape)), [shape]);
  const [start, setStart] = useState<StartLetter>(written?.start ?? DEFAULT_START);
  const [vowel, setVowel] = useState<VowelLetter>(written?.vowel ?? "o");
  const [ending, setEnding] = useState<EndingLetter>(written?.ending ?? "none");
  const [step, setStep] = useState<StepName>(written?.step ?? "1/16");
  const [table, setTable] = useState<VowelTable>(DEFAULT_TABLE);
  const [glide, setGlide] = useState<Glide>(DEFAULT_GLIDE);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const [bending, setBending] = useState(false);
  const word = wordText(start, vowel, ending);

  const write = () => {
    const r = writeWordCommands(synthStore.getState().song, channelId, node, { start, vowel, ending, step }, { table, glide });
    if (r.commands === undefined) return setProblem(r.problem);
    setProblem(undefined);
    synthStore.getState().edit(`Vowel: ${word}`, r.commands);
  };
  const remove = () => {
    const cmds = removeWordCommands(synthStore.getState().song, channelId, node);
    if (cmds.length > 0) synthStore.getState().edit("Remove the syllable", cmds);
  };

  return (
    <section className="cs-fx__sec cs-vowel__picker" data-ctl="vowel.picker" aria-label="Syllable">
      <h3 className="cs-fx__h"><Tape size="s">Syllable</Tape></h3>
      <Row ctl="vowel.start" label="Start" values={START_LETTERS} value={start} text={(v) => v.toUpperCase()} onPick={setStart} />
      <Row ctl="vowel.vowel" label="Vowel" values={VOWEL_LETTERS} value={vowel} text={(v) => v.toUpperCase()} onPick={setVowel} />
      <Row ctl="vowel.ending" label="Ending" values={ENDING_LETTERS} value={ending} text={(v) => ENDING_LABEL[v]} onPick={setEnding} />
      <Row ctl="vowel.step" label="Step" values={STEP_NAMES} value={step} text={(v) => v} onPick={setStep} />
      <Row ctl="vowel.table" label="Table" values={VOWEL_TABLE_NAMES} value={table} text={(v) => (v === "bass" ? "Bass" : "Tenor")} onPick={setTable} />
      <Row ctl="vowel.glide" label="Glide" values={["pitch", "hz"] as const} value={glide} text={(v) => (v === "pitch" ? "Pitch" : "Hz")} onPick={setGlide} />
      <div className="cs-fx__row cs-vowel__word">
        <span className="cs-lbl">Word</span>
        <b data-ctl="vowel.word" aria-live="polite">{word}</b>
        <span className="cs-readout__unit" data-ctl="vowel.written">{shape === undefined ? "not written yet" : `written: ${shape.name}`}</span>
      </div>
      <div className="cs-fx__row cs-vowel__actions">
        <Key ctl="vowel.write" label="Write" onClick={write} />
        <Key ctl="vowel.bend" label="Bend" disabled={shape === undefined} onClick={() => setBending(true)} />
        <Key ctl="vowel.remove" label="Remove" disabled={shape === undefined} onClick={remove} />
      </div>
      {!hasNotes && <p className="cs-fx__none" data-ctl="vowel.hint">This track has no notes yet. The syllable restarts with each note, so there is nothing to say until it has some.</p>}
      {problem !== undefined && <p className="cs-fx__none" role="alert" data-ctl="vowel.problem">{problem}</p>}
      {bending && shape !== undefined && <ShapeEditor open onClose={() => setBending(false)} shapeId={shape.id} />}
    </section>
  );
}

/**
 * The Vowel section of a track's FX sheet. `facts` is the module's descriptor (given by a test, else the loaded one): without it the module is not
 * installed and nothing is offered. A track without the effect gets an "Add Vowel" key; one with it gets the knobs and the picker.
 */
export function VowelSection({ channelId, facts: given }: { channelId: string; facts?: ModuleFacts }) {
  const stored = useModules((s) => s.facts[VOWEL_MODULE]);
  const facts = given ?? stored;
  const node = useSynth((s) => vowelNodeOf(s.song, channelId)?.id);
  const name = useSynth((s) => s.song.channels.find((c) => c.id === channelId)?.name ?? channelId);
  const panel = useMemo(() => (facts === undefined ? undefined : buildPanel(facts, VOWEL_LAYOUT)), [facts]);
  if (node === undefined) {
    if (facts === undefined) return null;
    return (
      <section className="cs-fx__sec" data-ctl="vowel" aria-label="Vowel">
        <h3 className="cs-fx__h"><Tape size="s">Vowel</Tape></h3>
        <p className="cs-fx__none">A talking filter: the track says a syllable on every note.</p>
        <Key
          ctl="vowel.add"
          label="Add Vowel"
          onClick={() => {
            const cmd = addVowelCommand(synthStore.getState().song, channelId);
            if (cmd !== undefined) synthStore.getState().edit(`${name}: add Vowel`, [cmd]);
          }}
        />
      </section>
    );
  }
  const owner = { kind: "channel", id: channelId } as const;
  return (
    <section className="cs-fx__sec" data-ctl="vowel" aria-label="Vowel">
      <h3 className="cs-fx__h"><Tape size="s">Vowel</Tape></h3>
      <div className="cs-fx__row">
        <InsertToggle owner={owner} node={node} ctl="vowel.on" label="Vowel" />
      </div>
      {panel?.plates.map((plate) => (
        <div key={plate.id} className="cs-vowel__plate" data-ctl={`vowel.plate.${plate.id}`}>
          <span className="cs-lbl">{plate.title}</span>
          <div className="cs-fx__row">
            {plate.controls.map((m) => <FxKnob key={m.param} owner={owner} node={node} model={m} ctl={`vowel.${m.param}`} />)}
          </div>
        </div>
      ))}
      <SyllablePicker channelId={channelId} node={node} />
    </section>
  );
}
