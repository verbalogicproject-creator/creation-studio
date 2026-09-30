// The macro row (four knobs under the Quick plate) and the connections panel. A macro knob moves
// every target it is connected to: live values for each (liveParam) while dragged, and ONE command that sets the
// macro's value when it is let go. The targets' own values are derived, not stored (macros.ts).
//
// A connection is a macro driving a parameter of the instrument (or another macro) through a converter built from
// the target's own spec (connections.ts). The panel's rows speak the target's units:
//   Hz      min and max in Hz, with "Snap to note" in the entry sheet
//   time    min and max in ms or s, with "Sync to tempo" (note values at the song's tempo) in the entry sheet
//   dB, %   in dB and percent
//   pan     centre-based: 0 is the middle, the macro swings both ways around the knob
//   switch  no range: "on above 50 % of the macro"
// and every connection has how it acts (Adds to the knob, or Sets the value), its depth, Invert and its curve.
// The macro's own knob is in the sheet, so the change can be heard while it is open (live preview).
import type { Song } from "@creation-studio/synth";
import { useMemo, useState } from "react";
import { liveParam, setTouched } from "../audio.ts";
import { tempoPresets } from "../connections.ts";
import { Key } from "../controls/Key.tsx";
import { Knob } from "../controls/Knob.tsx";
import type { ParamSpec } from "../controls/logic.ts";
import type { EntryPreset } from "../controls/NumberEntry.tsx";
import { Sheet } from "../controls/Sheet.tsx";
import { Tape } from "../controls/Tape.tsx";
import { TextEntry } from "../controls/TextEntry.tsx";
import { taperOf, type ControlModel } from "../layouts.ts";
import { MACRO_CURVES, MACRO_NODE, addTargetCommand, addTargetProblem, evaluateChannel, liveValues, macrosOf, macroValueCommand, removeTargetCommand, renameMacroCommand, setTargetCommand, specOfControl, type MacroCurve, type MacroModel, type MacroTarget, type TargetPatch } from "../macros.ts";
import { synthStore, useSynth } from "../store.ts";
import { EntryField } from "./ParamControl.tsx";

const MACRO_SPEC: ParamSpec = { min: 0, max: 100, unit: "%", default: 0, decimals: 0 };
const DEPTH_SPEC: ParamSpec = { min: 0, max: 100, unit: "%", default: 100, decimals: 0 };
const channelName = (id: string) => synthStore.getState().song.channels.find((c) => c.id === id)?.name ?? id;

/** The macro's knob: live values to every connected parameter while dragged, one command on release. */
export function MacroKnob({ channelId, macro, ctl, onLongPress }: { channelId: string; macro: MacroModel; ctl: string; onLongPress?: () => void }) {
  return (
    <Knob
      ctl={ctl}
      label={macro.name}
      size="md"
      value={macro.value * 100}
      spec={MACRO_SPEC}
      onLongPress={onLongPress}
      onChange={(v) => {
        const song = synthStore.getState().song;
        for (const t of liveValues(song, channelId, macro.id, v / 100)) liveParam({ kind: "instrument", channel: channelId, param: t.param }, t.value);
      }}
      onCommit={(v) => {
        const cmd = macroValueCommand(synthStore.getState().song, channelId, macro.id, v / 100);
        if (cmd !== undefined) synthStore.getState().edit(`${channelName(channelId)} ${macro.name}`, [cmd]);
      }}
      onTouch={setTouched}
    />
  );
}

/** One macro in the row: its name on tape (tap to rename), the knob, and a Targets key. */
function MacroColumn({ channelId, macro, n, onRename, onConnections }: { channelId: string; macro: MacroModel; n: number; onRename: () => void; onConnections: () => void }) {
  return (
    <div className="cs-macro" data-ctl={`macro.${n}`}>
      <Tape size="s" ctl={`macro.${n}.name`} onClick={onRename} ariaLabel={`${macro.name}. Tap to rename.`}>
        {macro.name}
      </Tape>
      <MacroKnob channelId={channelId} macro={macro} ctl={`macro.${n}.knob`} onLongPress={onConnections} />
      <Key ctl={`macro.${n}.connections`} variant="ghost" label={`Targets · ${macro.targets.length}`} ariaLabel={`${macro.name}: connections, ${macro.targets.length} ${macro.targets.length === 1 ? "target" : "targets"}`} onClick={onConnections} />
    </div>
  );
}

/** `choices`: the parameters a macro may drive (the panel's controls, see macros.ts paramChoices). */
export function MacroRow({ channelId, choices }: { channelId: string; choices: ControlModel[] }) {
  const song = useSynth((s) => s.song);
  const macros = useMemo(() => macrosOf(song, channelId), [song, channelId]);
  const [renaming, setRenaming] = useState<number | undefined>(undefined);
  const [connecting, setConnecting] = useState<number | undefined>(undefined);
  return (
    <section className="cs-plate cs-pl cs-pl--wide cs-macros" data-ctl="macro.row" aria-label="Macros">
      <header className="cs-pl__head">
        <Tape size="s">Macros</Tape>
      </header>
      <div className="cs-pl__row cs-macros__row">
        {macros.map((m, i) => (
          <MacroColumn key={m.id} channelId={channelId} macro={m} n={i + 1} onRename={() => setRenaming(i + 1)} onConnections={() => setConnecting(i + 1)} />
        ))}
      </div>
      <TextEntry
        open={renaming !== undefined}
        ctl="macro.rename"
        title={renaming === undefined ? "Macro" : `Macro ${renaming}`}
        value={renaming === undefined ? "" : (macros[renaming - 1]?.name ?? "")}
        onSet={(name) => {
          const m = renaming === undefined ? undefined : macros[renaming - 1];
          const cmd = m === undefined ? undefined : renameMacroCommand(synthStore.getState().song, channelId, m.id, name);
          if (cmd !== undefined) synthStore.getState().edit(`${channelName(channelId)} rename ${m!.name}`, [cmd]);
          setRenaming(undefined);
        }}
        onClose={() => setRenaming(undefined)}
      />
      <ConnectionsSheet open={connecting !== undefined} onClose={() => setConnecting(undefined)} channelId={channelId} n={connecting ?? 1} choices={choices} />
    </section>
  );
}

// ---------- connections ----------

const CURVE_LABEL: Record<MacroCurve, string> = { linear: "Linear", exponential: "Exponential", logarithmic: "Logarithmic" };

/** Another macro as a target: a 0..100 % control. */
const macroControl = (m: MacroModel): ControlModel => ({
  param: m.id,
  label: m.name,
  control: "knob",
  spec: { min: 0, max: 100, default: 0, unit: "%", decimals: 0 },
  taper: "lin",
  scale: 100,
  native: { name: m.id, address: m.id, type: "slider", min: 0, max: 1, default: 0, step: undefined, unit: undefined, curve: "lin" },
});

/** The model of a row's min or max: a pitch offers "Snap to note" (the entry sheet takes note names too). */
const rowModel = (c: ControlModel, label: string): ControlModel => ({ ...c, label, spec: c.spec.unit === "Hz" ? { ...c.spec, note: "show" } : c.spec });

/** "Sync to tempo" for a time target: the note values at the tempo, as keys in the entry sheet. */
const syncPresets = (c: ControlModel, bpm: number): EntryPreset[] | undefined =>
  c.spec.unit === "s" ? tempoPresets(bpm).filter((p) => p.seconds >= c.native.min && p.seconds <= c.native.max).map((p) => ({ label: `Sync ${p.label}`, value: p.seconds * c.scale })) : undefined;

/** The panel's content: the macro knob (a live preview), and each connection. `given` shows a song instead of the live one (tests). */
export function ConnectionsContent({ channelId, n, choices, given }: { channelId: string; n: number; choices: ControlModel[]; given?: Song }) {
  const live = useSynth((s) => s.song);
  const song = given ?? live;
  const macros = macrosOf(song, channelId);
  const macro = macros[n - 1]!;
  const others = macros.filter((m) => m.id !== macro.id);
  const bpm = song.tempo[0]?.bpm ?? 145;
  const name = channelName(channelId);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const cycle = evaluateChannel(song, channelId).cycle;
  const run = (cmd: ReturnType<typeof setTargetCommand>, label: string) => {
    if (cmd !== undefined) {
      setProblem(undefined);
      synthStore.getState().edit(`${name} ${macro.name} ${label}`, [cmd]);
    }
  };
  const control = (t: MacroTarget): ControlModel | undefined => {
    if (t.target.node !== MACRO_NODE) return choices.find((c) => c.param === t.target.param);
    const m = others.find((x) => x.id === t.target.param);
    return m === undefined ? undefined : macroControl(m);
  };
  const patch = (i: number, p: TargetPatch, label: string) => run(setTargetCommand(song, channelId, macro.id, i, p), label);
  const node = song.channels.find((x) => x.id === channelId)?.instrument?.nodes[0]?.id ?? "";
  const free = choices.find((c) => !macro.targets.some((t) => t.target.node !== MACRO_NODE && t.target.param === c.param));
  const freeMacro = others.find((m) => !macro.targets.some((t) => t.target.node === MACRO_NODE && t.target.param === m.id));
  return (
    <div className="cs-conn" data-ctl="conn">
      <div className="cs-conn__top">
        <MacroKnob channelId={channelId} macro={macro} ctl="conn.knob" />
        <p className="cs-fx__none">Turn the knob to hear what it does. A connection adds to the parameter&apos;s own knob, or sets it; the knob&apos;s 0 to 100 % is the connection&apos;s reach.</p>
      </div>
      {(problem !== undefined || cycle !== undefined) && (
        <div className="cs-banner cs-banner--error" role="alert" data-ctl="conn.problem">
          {problem ?? "These macros drive each other in a circle, so their connections to each other are paused. Remove one."}
        </div>
      )}
      {macro.targets.length === 0 ? (
        <p className="cs-panel__msg" data-ctl="conn.empty">
          This macro is not connected to anything yet. Add a target.
        </p>
      ) : (
        <ol className="cs-conn__list" aria-label="Connections">
          {macro.targets.map((t, i) => {
            const c = control(t);
            const k = i + 1;
            const spec = c === undefined ? undefined : specOfControl(c);
            const value = t.target.node === MACRO_NODE ? `macro:${t.target.param}` : t.target.param;
            return (
              <li key={`${t.target.node}-${t.target.param}`} className="cs-fx__sec" data-ctl={`conn.target.${k}`}>
                <div className="cs-conn__head">
                  <select
                    className="cs-conn__select"
                    data-ctl={`conn.target.${k}.param`}
                    aria-label={`Connection ${k} target`}
                    value={value}
                    onChange={(e) => {
                      const v = e.target.value;
                      const toMacro = v.startsWith("macro:");
                      const param = toMacro ? v.slice(6) : v;
                      const why = addTargetProblem(song, channelId, macro.id, { param, node: toMacro ? MACRO_NODE : undefined });
                      if (why !== undefined) return setProblem(why);
                      const next = toMacro ? undefined : choices.find((x) => x.param === param);
                      patch(i, { param, node: toMacro ? MACRO_NODE : node, min: toMacro ? 0 : (next?.native.min ?? 0), max: toMacro ? 1 : (next?.native.max ?? 1) }, "target");
                    }}
                  >
                    {c === undefined && <option value={value}>{t.target.param}</option>}
                    {choices.map((x) => (
                      <option key={x.param} value={x.param}>
                        {x.label}
                      </option>
                    ))}
                    {others.map((m) => (
                      <option key={m.id} value={`macro:${m.id}`}>
                        {`${m.name} (macro)`}
                      </option>
                    ))}
                  </select>
                  <Key ctl={`conn.target.${k}.remove`} square variant="ghost" label="×" ariaLabel={`Remove connection ${k}`} onClick={() => run(removeTargetCommand(song, channelId, macro.id, i), "remove connection")} />
                </div>
                {c !== undefined && spec?.kind === "switch" ? (
                  <p className="cs-conn__note" data-ctl={`conn.target.${k}.threshold`}>
                    {c.label} is a switch: it turns on above 50 % of the macro.
                  </p>
                ) : (
                  c !== undefined && (
                    <div className="cs-fx__row">
                      {(["min", "max"] as const).map((end) => (
                        <EntryField
                          key={end}
                          ctl={`conn.target.${k}.${end}`}
                          model={rowModel(c, end === "min" ? "Min" : "Max")}
                          shown={t[end] * c.scale}
                          taper={taperOf(c)}
                          presets={syncPresets(c, bpm)}
                          onChange={() => undefined}
                          onCommit={(v) => patch(i, { [end]: Number((v / c.scale).toFixed(6)) }, end)}
                        />
                      ))}
                      {spec?.bipolar === true && <p className="cs-conn__note">Centre is 0: the macro swings both ways around the knob.</p>}
                    </div>
                  )
                )}
                <div className="cs-conn__mode">
                  <div className="cs-seg" role="group" aria-label={`Connection ${k} mode`}>
                    <Key ctl={`conn.target.${k}.mode.add`} toggle on={t.mode === "add"} label="Adds" ariaLabel="Adds to the knob's own value" onClick={() => patch(i, { mode: "add" }, "mode")} />
                    <Key ctl={`conn.target.${k}.mode.set`} toggle on={t.mode === "set"} label="Sets" ariaLabel="Sets the value, replacing the knob" onClick={() => patch(i, { mode: "set" }, "mode")} />
                  </div>
                  {t.mode === "add" && spec?.kind !== "switch" && (
                    <Knob ctl={`conn.target.${k}.depth`} label="Depth" size="sm" value={t.depth * 100} spec={DEPTH_SPEC} onCommit={(v) => patch(i, { depth: v / 100 }, "depth")} onTouch={setTouched} />
                  )}
                  <Key ctl={`conn.target.${k}.invert`} toggle on={t.invert} label="Invert" ariaLabel="Invert: the macro works backwards" onClick={() => patch(i, { invert: !t.invert }, "invert")} />
                </div>
                <div className="cs-seg" role="group" aria-label={`Connection ${k} curve`}>
                  {MACRO_CURVES.map((cv) => (
                    <Key key={cv} ctl={`conn.target.${k}.curve.${cv}`} toggle on={t.curve === cv} label={CURVE_LABEL[cv]} onClick={() => patch(i, { curve: cv }, "curve")} />
                  ))}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <div className="cs-conn__mode">
        <Key
          ctl="conn.add"
          label="Add target"
          disabled={free === undefined && freeMacro === undefined}
          title={free === undefined && freeMacro === undefined ? "Everything is already connected" : undefined}
          onClick={() => {
            if (free !== undefined) return run(addTargetCommand(song, channelId, macro.id, { param: free.param, min: free.native.min, max: free.native.max }), "add connection");
            if (freeMacro !== undefined) {
              const why = addTargetProblem(song, channelId, macro.id, { param: freeMacro.id, node: MACRO_NODE });
              if (why !== undefined) return setProblem(why);
              run(addTargetCommand(song, channelId, macro.id, { node: MACRO_NODE, param: freeMacro.id, min: 0, max: 1 }), "add connection");
            }
          }}
        />
      </div>
    </div>
  );
}

export function ConnectionsSheet({ open, onClose, channelId, n, choices }: { open: boolean; onClose: () => void; channelId: string; n: number; choices: ControlModel[] }) {
  // Select the song, derive the macro with useMemo: a selector that builds a new object on every call makes zustand re-render without end (React error 185).
  const songForMacro = useSynth((s) => s.song);
  const macro = useMemo(() => macrosOf(songForMacro, channelId)[n - 1], [songForMacro, channelId, n]);
  if (!open || macro === undefined) return null;
  return (
    <Sheet open onClose={onClose} label={`Connections of ${macro.name}`} ctl="conn.sheet" tall title={<><Tape size="m">{macro.name}</Tape><span className="cs-entry__sub">Connections</span></>}>
      <ConnectionsContent channelId={channelId} n={n} choices={choices} />
    </Sheet>
  );
}
