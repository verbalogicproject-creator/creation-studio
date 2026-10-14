import { useControllerPreview } from "../midilearn.ts";
import { touchTarget } from "../lasttouched.ts";
import { sagIds } from "../../../desk/sag/ids.ts";
import { sourceAnchor } from "../../../desk/cables/anchors.ts";
// The macro row (four knobs under the Quick plate). A macro is a source on the song's patch bay: its cables are rows of `song.connections`
// (bay.ts), listed and edited in the cable sheet (CableSheet.tsx). A macro knob moves every parameter its cables reach: live values
// through the table (live.ts) while dragged, and ONE command that sets the macro's value when it is let go. The targets' own values are
// derived, not stored (params.ts paramValue).
import { useMemo, useState } from "react";
import { useAppliedValue } from "../applied.ts";
import { setTouched } from "../audio.ts";
import { connectionsFrom, sourceKey } from "../bay.ts";
import { Key } from "../controls/Key.tsx";
import { Knob } from "../controls/Knob.tsx";
import type { ParamSpec } from "../controls/logic.ts";
import { Tape } from "../controls/Tape.tsx";
import { TextEntry } from "../controls/TextEntry.tsx";
import { driveLive, touching } from "../live.ts";
import { toggleModRec, useModRec } from "../modrec.ts";
import { macroSource, macrosOf, macroValueCommand, renameMacroCommand, type MacroModel } from "../macros.ts";
import { synthStore, useSynth } from "../store.ts";
import { CableSheet } from "./CableSheet.tsx";

const MACRO_SPEC: ParamSpec = { min: 0, max: 100, unit: "%", default: 0, decimals: 0 };
const channelName = (id: string) => synthStore.getState().song.channels.find((c) => c.id === id)?.name ?? id;

/** The macro's knob: live values to every parameter its cables reach while dragged, one command on release. */
export function MacroKnob({ channelId, macro, ctl, onLongPress }: { channelId: string; macro: MacroModel; ctl: string; onLongPress?: () => void }) {
  const preview = useControllerPreview({ kind: "macro", channel: channelId, ref: macro.id });
  const applied = useAppliedValue("@node", `macro:${channelId}/${macro.id}`);
  return (
    <Knob
      ctl={ctl}
      sagId={sagIds.source(sourceAnchor(macroSource(channelId, macro.id)))}
      label={macro.name}
      size="md"
      value={(preview ?? applied ?? macro.value) * 100}
      spec={MACRO_SPEC}
      onLongPress={onLongPress}
      onChange={(v) => { touchTarget({ kind: "macro", channel: channelId, ref: macro.id }, macro.name); driveLive(synthStore.getState().song, [{ source: macroSource(channelId, macro.id), value: v / 100 }]); }}
      onCommit={(v) => {
        const cmd = macroValueCommand(synthStore.getState().song, channelId, macro.id, v / 100);
        if (cmd !== undefined) synthStore.getState().edit(`${channelName(channelId)} ${macro.name}`, [cmd]);
      }}
      onTouch={touching([macroSource(channelId, macro.id)])}
    />
  );
}

/** One macro in the row: its name on tape (tap to rename), the knob, and a Cables key with how many cables it has. */
function MacroColumn({ channelId, macro, n, cables, onRename, onConnections }: { channelId: string; macro: MacroModel; n: number; cables: number; onRename: () => void; onConnections: () => void }) {
  const source = macroSource(channelId, macro.id);
  const armed = useModRec((s) => s.armed.includes(sourceKey(source)));
  return (
    <div className="cs-macro" data-ctl={`macro.${n}`}>
      <Tape size="s" ctl={`macro.${n}.name`} onClick={onRename} ariaLabel={`${macro.name}. Tap to rename.`}>
        {macro.name}
      </Tape>
      <MacroKnob channelId={channelId} macro={macro} ctl={`macro.${n}.knob`} onLongPress={onConnections} />
      <Key ctl={`macro.${n}.record`} toggle lamp="tally" on={armed} variant="ghost" label="Rec" ariaLabel={`${macro.name}: ${armed ? "stop recording moves" : "record moves while playing"}`} title="Record this macro's moves while the transport plays; one envelope is written on stop" onClick={() => void toggleModRec(source)} />
      <Key ctl={`macro.${n}.connections`} variant="ghost" label={`Cables · ${cables}`} ariaLabel={`${macro.name}: cables, ${cables} ${cables === 1 ? "cable" : "cables"}`} onClick={onConnections} />
    </div>
  );
}

export function MacroRow({ channelId }: { channelId: string }) {
  const song = useSynth((s) => s.song);
  const macros = useMemo(() => macrosOf(song, channelId), [song, channelId]);
  const counts = useMemo(() => macros.map((m) => connectionsFrom(song, macroSource(channelId, m.id)).length), [song, channelId, macros]);
  const [renaming, setRenaming] = useState<number | undefined>(undefined);
  const [connecting, setConnecting] = useState<number | undefined>(undefined);
  return (
    <section className="cs-plate cs-pl cs-pl--wide cs-macros" data-ctl="macro.row" aria-label="Macros">
      <header className="cs-pl__head">
        <Tape size="s">Macros</Tape>
      </header>
      <div className="cs-pl__row cs-macros__row">
        {macros.map((m, i) => (
          <MacroColumn key={m.id} channelId={channelId} macro={m} n={i + 1} cables={counts[i]!} onRename={() => setRenaming(i + 1)} onConnections={() => setConnecting(i + 1)} />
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
      <CableSheet open={connecting !== undefined} onClose={() => setConnecting(undefined)} sources={connecting === undefined ? [] : [macroSource(channelId, macros[connecting - 1]!.id)]} home={channelId} />
    </section>
  );
}
