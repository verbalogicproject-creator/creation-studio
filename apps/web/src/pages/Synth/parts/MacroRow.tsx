// The macro row (four knobs under the Quick plate) and the connections panel. A macro knob moves
// every target it drives: live values for each (liveParam) while dragged, and ONE command that sets the
// macro's value when it is let go. The targets' own values are derived, not stored (macros.ts). The name
// on the tape above a knob is editable (tap it); the Targets key (or a long press on the knob) opens the
// connections sheet: the parameters the macro drives, each with its min, max and curve, and the knob
// itself, so the change can be heard while the sheet is open.
import { useMemo, useState } from "react";
import { liveParam, setTouched } from "../audio.ts";
import { Key } from "../controls/Key.tsx";
import { Knob } from "../controls/Knob.tsx";
import type { ParamSpec } from "../controls/logic.ts";
import { Sheet } from "../controls/Sheet.tsx";
import { Tape } from "../controls/Tape.tsx";
import { TextEntry } from "../controls/TextEntry.tsx";
import { MACRO_COUNT, MACRO_CURVES, addTargetCommand, liveValues, macrosOf, macroValueCommand, removeTargetCommand, renameMacroCommand, setTargetCommand, type MacroCurve, type MacroModel } from "../macros.ts";
import { taperOf, type ControlModel } from "../layouts.ts";
import type { Song } from "@creation-studio/synth";
import { synthStore, useSynth } from "../store.ts";
import { EntryField } from "./ParamControl.tsx";

const MACRO_SPEC: ParamSpec = { min: 0, max: 100, unit: "%", default: 0, decimals: 0 };
const channelName = (id: string) => synthStore.getState().song.channels.find((c) => c.id === id)?.name ?? id;

/** The macro's knob: live values to every target while dragged, one command on release. */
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
        for (const t of liveValues(song, channelId, macro, v / 100)) liveParam({ kind: "instrument", channel: channelId, param: t.param }, t.value);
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
    <section className="cs-plate cs-pl cs-pl--wide cs-macros" data-ctl={`macro.row`} aria-label="Macros">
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

const CURVE_LABEL: Record<MacroCurve, string> = { linear: "Linear", exponential: "Exponential", logarithmic: "Logarithmic", hold: "Hold" };

/** The panel's content: the macro knob (a live preview), and each target with its parameter, min, max and curve. */
export function ConnectionsContent({ channelId, n, choices, given }: { channelId: string; n: number; choices: ControlModel[]; /** A song to show instead of the live one (tests). */ given?: Song }) {
  const live = useSynth((s) => s.song);
  const song = given ?? live;
  const macro = macrosOf(song, channelId)[n - 1]!;
  const name = channelName(channelId);
  const run = (cmd: ReturnType<typeof setTargetCommand>, label: string) => {
    if (cmd !== undefined) synthStore.getState().edit(`${name} ${macro.name} ${label}`, [cmd]);
  };
  const free = choices.find((c) => !macro.targets.some((t) => t.target.param === c.param));
  return (
    <div className="cs-conn" data-ctl="conn">
      <div className="cs-conn__top">
        <MacroKnob channelId={channelId} macro={macro} ctl="conn.knob" />
        <p className="cs-fx__none">Turn the knob to hear what it does. Each target moves from its min to its max as the knob goes from 0 to 100 %.</p>
      </div>
      {macro.targets.length === 0 ? (
        <p className="cs-panel__msg" data-ctl="conn.empty">
          This macro drives nothing yet. Add a target.
        </p>
      ) : (
        <ol className="cs-conn__list" aria-label="Targets">
          {macro.targets.map((t, i) => {
            const choice = choices.find((c) => c.param === t.target.param);
            const k = i + 1;
            return (
              <li key={`${t.target.param}-${i}`} className="cs-fx__sec" data-ctl={`conn.target.${k}`}>
                <div className="cs-conn__head">
                  <select className="cs-conn__select" data-ctl={`conn.target.${k}.param`} aria-label={`Target ${k} parameter`} value={t.target.param} onChange={(e) => {
                    const next = choices.find((c) => c.param === e.target.value);
                    run(setTargetCommand(song, channelId, macro.id, i, { param: e.target.value, ...(next === undefined ? {} : { min: next.native.min, max: next.native.max }) }), "target");
                  }}>
                    {choice === undefined && <option value={t.target.param}>{t.target.param}</option>}
                    {choices.map((c) => (
                      <option key={c.param} value={c.param}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <Key ctl={`conn.target.${k}.remove`} square variant="ghost" label="×" ariaLabel={`Remove target ${k}`} onClick={() => run(removeTargetCommand(song, channelId, macro.id, i), "remove target")} />
                </div>
                {choice !== undefined && (
                  <div className="cs-fx__row">
                    {(["min", "max"] as const).map((end) => (
                      <EntryField
                        key={end}
                        ctl={`conn.target.${k}.${end}`}
                        model={{ ...choice, label: end === "min" ? "Min" : "Max" }}
                        shown={t[end] * choice.scale}
                        taper={taperOf(choice)}
                        onChange={() => undefined}
                        onCommit={(v) => run(setTargetCommand(song, channelId, macro.id, i, { [end]: Number((v / choice.scale).toFixed(6)) }), end)}
                      />
                    ))}
                    <div className="cs-seg" role="group" aria-label={`Target ${k} curve`}>
                      {MACRO_CURVES.map((c) => (
                        <Key key={c} ctl={`conn.target.${k}.curve.${c}`} toggle on={t.curve === c} label={CURVE_LABEL[c]} onClick={() => run(setTargetCommand(song, channelId, macro.id, i, { curve: c }), "curve")} />
                      ))}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
      <Key
        ctl="conn.add"
        label="Add target"
        disabled={free === undefined}
        title={free === undefined ? "Every parameter is already a target" : undefined}
        onClick={() => free !== undefined && run(addTargetCommand(song, channelId, macro.id, { param: free.param, min: free.native.min, max: free.native.max }), "add target")}
      />
    </div>
  );
}

export function ConnectionsSheet({ open, onClose, channelId, n, choices }: { open: boolean; onClose: () => void; channelId: string; n: number; choices: ControlModel[] }) {
  const macro = useSynth((s) => macrosOf(s.song, channelId)[n - 1]);
  if (!open || macro === undefined) return null;
  return (
    <Sheet open onClose={onClose} label={`Connections of ${macro.name}`} ctl="conn.sheet" tall title={<><Tape size="m">{macro.name}</Tape><span className="cs-entry__sub">Connections</span></>}>
      <ConnectionsContent channelId={channelId} n={n} choices={choices} />
    </Sheet>
  );
}

export { MACRO_COUNT };
