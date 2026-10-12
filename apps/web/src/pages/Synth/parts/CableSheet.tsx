// The cable editor: ONE sheet for every source (a surface control, a macro, later a note, a meter, a modulator, the song). It lists the
// cables from the source, the rows of `song.connections` (bay.ts), and adds more. Every row speaks the target's own units:
//   Hz      min and max in Hz, with "Snap to note" in the entry sheet
//   time    min and max in ms or s, with "Sync to tempo" (note values at the song's tempo) in the entry sheet
//   dB, %   in dB and percent
//   pan     centre-based: 0 is the middle, the source swings both ways around the knob
//   switch  no range: "on above 50 % of the source"
// and every cable says how it acts (Adds to the knob, or Sets the value), its depth, Invert, its curve, and, for a pad or a meter,
// its Smoothing. Returns and the master carry a warning chip and a capped reach. A loop or a cable into itself is refused with the
// validator's sentence. The source's own knob is in the sheet, so the change can be heard while it is open (live preview).
//
// The target picker lists the SUGGESTED targets for the kind of source first (Quick knobs, sends, each effect's main knobs), then every
// target by scope. "Crossfade two tracks" is a recipe that adds two cables (bay.ts crossfadeCommands).
import { ALL_CURVES, tempoPresets, type Command, type Connection, type ConnectionSource, type ConnectionTarget, type Song } from "@creation-studio/synth";
import { useEffect, useMemo, useState, type ComponentType, type SelectHTMLAttributes } from "react";
import { useAppliedValue } from "../applied.ts";
import { setTouched } from "../audio.ts";
import { SCOPE_LABEL, addCable, connectionsFrom, crossfadeCommands, defaultReach, entryFor, insertNodesOf, offersCrossfade, optionGroups, reachCap, removeCable, setCable, sourceKey, sourceName, specForRow, targetCatalog, targetKey, type TargetEntry } from "../bay.ts";
import { Key } from "../controls/Key.tsx";
import { Knob } from "../controls/Knob.tsx";
import type { ParamSpec } from "../controls/logic.ts";
import type { EntryPreset } from "../controls/NumberEntry.tsx";
import { Sheet } from "../controls/Sheet.tsx";
import { Tape } from "../controls/Tape.tsx";
import { controlFor, taperOf, type ControlModel } from "../layouts.ts";
import { driveLive, touching } from "../live.ts";
import { macroValueCommand, macrosOf } from "../macros.ts";
import { loadModuleFacts, useModules, type ModuleParam } from "../modules.ts";
import { synthStore, useSynth } from "../store.ts";
import { controlValueCommand } from "../surface.ts";
import { clearMarks, marksOf, markedEntries, storedMarks, useWire } from "../wire.ts";
import { EntryField } from "./ParamControl.tsx";

const DEPTH_SPEC: ParamSpec = { min: 0, max: 100, unit: "%", default: 100, decimals: 0 };
const SOURCE_SPEC: ParamSpec = { min: 0, max: 100, unit: "%", default: 0, decimals: 0 };
const CURVE_LABEL: Record<string, string> = { linear: "Linear", exponential: "Exponential", logarithmic: "Logarithmic", hold: "Hold" };
const SMOOTH: ModuleParam = { name: "smooth", address: "smooth", type: "slider", min: 0, max: 5000, default: 0, step: 1, unit: undefined, curve: "lin" };
type SelectControl = "select" | ComponentType<SelectHTMLAttributes<HTMLSelectElement>>;

/** The model of a target's entry fields (units, taper, scale): the layout's item when it has one, else the descriptor's parameter. */
export function modelOf(e: Pick<TargetEntry, "param" | "item" | "target">): ControlModel {
  if (e.target.kind === "macro" || e.target.kind === "control") return controlFor(e.param, { param: e.param.name, label: "Value", percent: true });
  return controlFor(e.param, e.item);
}

/** The model of a row's min or max: a pitch offers "Snap to note" (the entry sheet takes note names too). */
const rowModel = (c: ControlModel, label: string): ControlModel => ({ ...c, label, spec: c.spec.unit === "Hz" ? { ...c.spec, note: "show" } : c.spec });

/** "Sync to tempo" for a time target: the note values at the tempo, as keys in the entry sheet. */
const syncPresets = (c: ControlModel, bpm: number): EntryPreset[] | undefined =>
  c.spec.unit === "s" ? tempoPresets(bpm).filter((p) => p.seconds >= c.native.min && p.seconds <= c.native.max).map((p) => ({ label: `Sync ${p.label}`, value: p.seconds * c.scale })) : undefined;

/** Smoothing is for sources that jump or flutter: a pad, a meter. */
export function showsSmoothing(song: Song, source: ConnectionSource): boolean {
  if (source.kind === "meter") return true;
  return source.kind === "control" && song.surface.controls.find((c) => c.id === source.ref)?.type === "pad";
}

/** What a source's own knob shows and commits (a control's value, a macro's value); undefined for a source the page does not hold. */
function useSourceValue(source: ConnectionSource): number | undefined {
  return useSynth((s) => {
    if (source.kind === "control") {
      const c = s.song.surface.controls.find((x) => x.id === source.ref);
      return c === undefined ? undefined : source.axis === "y" ? (c.value2 ?? 0) : c.value;
    }
    if (source.kind === "macro") return macrosOf(s.song, source.channel).find((m) => m.id === source.ref)?.value;
    return undefined;
  });
}

/** The source's own knob: live values through the table while dragged, one command on release. */
export function SourceKnob({ source, ctl }: { source: ConnectionSource; ctl: string }) {
  const value = useSourceValue(source);
  const applied = useAppliedValue(source.kind === "control" || source.kind === "macro" ? "@node" : undefined, sourceKey(source));
  if (value === undefined) return null;
  const isPadLike = source.kind === "control" && ["pad", "toggle"].includes(synthStore.getState().song.surface.controls.find((c) => c.id === source.ref)?.type ?? "");
  if (isPadLike) return null;
  return (
    <Knob
      ctl={ctl}
      label={sourceName(synthStore.getState().song, source)}
      size="md"
      value={(applied ?? value) * 100}
      spec={SOURCE_SPEC}
      onChange={(v) => driveLive(synthStore.getState().song, [{ source, value: v / 100 }])}
      onCommit={(v) => {
        const song = synthStore.getState().song;
        const cmd =
          source.kind === "macro"
            ? macroValueCommand(song, source.channel, source.ref, v / 100)
            : source.kind === "control"
              ? (() => {
                  const c = song.surface.controls.find((x) => x.id === source.ref);
                  return c === undefined ? undefined : source.axis === "y" ? controlValueCommand(c.id, c.value, v / 100) : controlValueCommand(c.id, v / 100, c.type === "xy" ? (c.value2 ?? 0) : undefined);
                })()
              : undefined;
        if (cmd !== undefined) synthStore.getState().edit(`${sourceName(song, source)} value`, [cmd]);
      }}
      onTouch={touching([source])}
    />
  );
}

type Pick_ = { kind: "list" } | { kind: "pick" } | { kind: "crossfade" };

/** The sheet's content. `sources`: the sources whose cables are listed (an XY pad has two). `home`: the source's own track, for the scope of each target. `given` shows a song instead of the live one (tests). */
export function CableContent({ sources, home, given, startPicking = false, Select = "select", onOpenTarget }: { sources: ConnectionSource[]; home?: string; given?: Song; startPicking?: boolean; Select?: SelectControl; onOpenTarget?: (target: ConnectionTarget) => void }) {
  const live = useSynth((s) => s.song);
  const song = given ?? live;
  const facts = useModules((s) => s.facts);
  const [axis, setAxis] = useState(0);
  const source = sources[Math.min(axis, sources.length - 1)]!;
  const [view, setView] = useState<Pick_>(startPicking ? { kind: "pick" } : { kind: "list" });
  const [problem, setProblem] = useState<string | undefined>(undefined);
  // Wiring mode (wire.ts): the picker opens on "Marked" when the user has marked parameters.
  const [scope, setScope] = useState<string>(() => (marksOf(song).length > 0 ? "marked" : "suggested"));
  const [xfade, setXfade] = useState<{ a: string; b: string }>(() => ({ a: song.channels[0]?.id ?? "", b: song.channels[1]?.id ?? "" }));
  const moduleIds = song.channels.flatMap((c) => [c.instrument?.nodes[0]?.module.id, ...insertNodesOf(song, c.id).map((n) => n.module.id)]).concat(song.buses.flatMap((b) => insertNodesOf(song, b.id).map((n) => n.module.id)), insertNodesOf(song, "master").map((n) => n.module.id)).filter((x): x is string => x !== undefined);
  const moduleKey = [...new Set(moduleIds)].join(",");
  useEffect(() => {
    if (given === undefined) void loadModuleFacts(moduleKey === "" ? [] : moduleKey.split(","));
  }, [moduleKey, given]);
  const entries = useMemo(() => targetCatalog(song, home), [song, home, facts]);
  const rows = connectionsFrom(song, source);
  const bpm = song.tempo[0]?.bpm ?? 145;
  const smoothing = showsSmoothing(song, source);
  const name = sourceName(song, source);
  const run = (r: { commands?: Command[]; problem?: string }, label: string): boolean => {
    if (r.commands === undefined) {
      setProblem(r.problem);
      return false;
    }
    setProblem(undefined);
    synthStore.getState().edit(`${name} ${label}`, r.commands);
    return true;
  };
  const marks = useWire((s) => s.marks[song.id] ?? storedMarks(song.id));
  const marked = useMemo(() => markedEntries(song, entries), [song, entries, marks]);
  const groups = useMemo(() => optionGroups(entries, source.kind, home, marked), [entries, source.kind, home, marked]);
  const isUsed = (e: TargetEntry) => rows.some((c) => targetKey(c.target) === e.id);

  if (view.kind === "crossfade") {
    return (
      <div className="cs-conn" data-ctl="cable.crossfade">
        <Key ctl="cable.crossfade.back" variant="ghost" label="Back" onClick={() => setView({ kind: "pick" })} />
        <p className="cs-fx__none">Crossfade two tracks: {name} moves the volume of track A down and track B up together. They meet 3 dB down in the middle, which is equal power. The far ends stop 12 dB down.</p>
        {problem !== undefined && (
          <div className="cs-banner cs-banner--error" role="alert" data-ctl="cable.problem">
            {problem}
          </div>
        )}
        {(["a", "b"] as const).map((k) => (
          <label key={k} className="cs-field">
            <span className="cs-knob__name">{k === "a" ? "Track A (at the bottom of the slider)" : "Track B (at the top)"}</span>
            <Select className="cs-conn__select" data-ctl={`cable.crossfade.${k}`} aria-label={`Crossfade track ${k.toUpperCase()}`} value={xfade[k]} onChange={(e) => setXfade({ ...xfade, [k]: e.target.value })}>
              {song.channels.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </label>
        ))}
        <Key
          ctl="cable.crossfade.add"
          label="Add crossfade"
          onClick={() => {
            if (run(crossfadeCommands(song, source, xfade.a, xfade.b), "crossfade")) setView({ kind: "list" });
          }}
        />
      </div>
    );
  }

  if (view.kind === "pick") {
    const current = groups.find((g) => g.id === scope) ?? groups[0];
    return (
      <div className="cs-conn" data-ctl="cable.pick">
        <Key ctl="cable.pick.back" variant="ghost" label="Back" onClick={() => setView({ kind: "list" })} />
        {problem !== undefined && (
          <div className="cs-banner cs-banner--error" role="alert" data-ctl="cable.problem">
            {problem}
          </div>
        )}
        {offersCrossfade(song, source) && <Key ctl="cable.pick.crossfade" label="Crossfade two tracks" onClick={() => setView({ kind: "crossfade" })} />}
        <div className="cs-seg cs-seg--wrap" role="group" aria-label="Where the cable goes">
          {groups.map((g) => (
            <Key key={g.id} ctl={`cable.pick.scope.${g.id}`} toggle on={current?.id === g.id} label={`${g.label} · ${g.entries.length}`} onClick={() => setScope(g.id)} />
          ))}
        </div>
        {current?.id === "marked" && (
          <div className="cs-conn__mode">
            <Key ctl="cable.pick.marked.clear" variant="ghost" label={`Clear marks · ${current.entries.length}`} onClick={() => clearMarks(song.id)} />
          </div>
        )}
        {current === undefined ? (
          <p className="cs-panel__msg" data-ctl="cable.pick.empty">
            Nothing to connect to yet. Open the instruments and effects first, so their parameters are known.
          </p>
        ) : (
          <ul className="cs-ctx" aria-label={current.label}>
            {current.entries.map((e, i) => {
              const taken = isUsed(e);
              return (
                <li key={e.id}>
                  <Key
                    ctl={`cable.pick.${current.id}.${i + 1}`}
                    className="cs-ctx__key"
                    disabled={taken}
                    title={taken ? `${name} already drives that` : undefined}
                    label={
                      <span className="cs-ctx__text">
                        <span className="cs-ctx__label">{e.label}</span>
                        <span className="cs-ctx__hint">{taken ? "Already connected" : `${e.group}${e.capped ? " · warning: capped reach" : ""}`}</span>
                      </span>
                    }
                    onClick={() => {
                      if (run(addCable(song, source, e), `to ${e.label}`)) setView({ kind: "list" });
                    }}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  }

  return (
    <div className="cs-conn" data-ctl="cable">
      {sources.length > 1 && (
        <div className="cs-seg" role="group" aria-label="Axis">
          {sources.map((s, i) => (
            <Key key={sourceKey(s)} ctl={`cable.axis.${s.kind === "shape" ? s.axis : s.kind === "control" && s.axis === "y" ? "y" : "x"}`} toggle on={i === axis} label={s.kind === "shape" ? (s.axis === "z" ? "Z (shade)" : "Y (height)") : s.kind === "control" && s.axis === "y" ? "Y axis" : "X axis"} onClick={() => setAxis(i)} />
          ))}
        </div>
      )}
      <div className="cs-conn__top">
        <SourceKnob source={source} ctl="cable.preview" />
        <p className="cs-fx__none">
          {name}. Move it to hear what it does. A cable adds to the parameter&apos;s own knob, or sets it; 0 to 100 % of {name} is the cable&apos;s reach.
        </p>
      </div>
      {problem !== undefined && (
        <div className="cs-banner cs-banner--error" role="alert" data-ctl="cable.problem">
          {problem}
        </div>
      )}
      {rows.length === 0 ? (
        <p className="cs-panel__msg" data-ctl="cable.empty">
          {name} is not connected to anything yet. Add a cable.
        </p>
      ) : (
        <ol className="cs-conn__list" aria-label="Cables">
          {rows.map((t, i) => (
            <CableRow key={t.id} song={song} row={t} k={i + 1} entries={entries} groups={groups} bpm={bpm} smoothing={smoothing} run={run} Select={Select} onOpenTarget={onOpenTarget} />
          ))}
        </ol>
      )}
      <div className="cs-conn__mode">
        <Key ctl="cable.add" label="Add cable" onClick={() => setView({ kind: "pick" })} />
      </div>
    </div>
  );
}

function CableRow({ song, row: t, k, entries, groups, bpm, smoothing, run, Select, onOpenTarget }: { song: Song; row: Connection; k: number; entries: TargetEntry[]; groups: ReturnType<typeof optionGroups>; bpm: number; smoothing: boolean; run: (r: { commands?: Command[]; problem?: string }, label: string) => boolean; Select: SelectControl; onOpenTarget?: (target: ConnectionTarget) => void }) {
  const entry = entryFor(entries, t.target);
  const c = entry === undefined ? undefined : modelOf(entry);
  const spec = specForRow(song, t);
  const cap = reachCap(song, t.target);
  const patch = (p: Parameters<typeof setCable>[2], label: string) => run(setCable(song, t.id, p), label);
  const smoothModel = controlFor(SMOOTH, { param: "smooth", label: "Smoothing", unit: "ms" });
  return (
    <li className="cs-fx__sec" data-ctl={`cable.row.${k}`} data-cable={t.id}>
      <div className="cs-conn__head">
        <Select
          className="cs-conn__select"
          data-ctl={`cable.row.${k}.param`}
          aria-label={`Cable ${k} target`}
          value={entry?.id ?? "unknown"}
          onChange={(e) => {
            const next = entries.find((x) => x.id === e.target.value);
            if (next === undefined) return;
            const reach = defaultReach(next);
            patch({ target: next.target, min: reach.min, max: reach.max }, "target");
          }}
        >
          {entry === undefined && <option value="unknown">{t.name ?? "A target that is not loaded"}</option>}
          {groups.map((g) => (
            <optgroup key={g.id} label={g.label}>
              {g.entries.map((x) => (
                <option key={x.id} value={x.id}>
                  {`${x.group} · ${x.label}`}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
        <Key ctl={`cable.row.${k}.remove`} square variant="ghost" label="×" ariaLabel={`Remove cable ${k}`} onClick={() => run({ commands: [removeCable(t.id)] }, "remove cable")} />
        {onOpenTarget !== undefined && <Key ctl={`cable.row.${k}.open`} label="Open target" onClick={() => onOpenTarget(t.target)} />}
      </div>
      <div className="cs-conn__mode">
        {entry !== undefined && (
          <span className="cs-chip" data-ctl={`cable.row.${k}.scope`}>
            {SCOPE_LABEL[entry.scope]}
          </span>
        )}
        {cap !== undefined && (
          <span className="cs-chip cs-chip--warn" data-ctl={`cable.row.${k}.warn`} role="note">
            {`Warning: ${entry?.scope === "master" ? "master" : "return"} is capped to ${spec.kind === "continuous" && entry?.param.unit === "dB" ? "6 dB" : "20 % of its range"}`}
          </span>
        )}
        {t.name !== undefined && <span className="cs-chip">{t.name}</span>}
      </div>
      {c !== undefined && spec.kind === "switch" ? (
        <p className="cs-conn__note" data-ctl={`cable.row.${k}.threshold`}>
          {c.label} is a switch: it turns on above 50 % of the source.
        </p>
      ) : (
        c !== undefined && (
          <div className="cs-fx__row">
            {(["min", "max"] as const).map((end) => (
              <EntryField
                key={end}
                ctl={`cable.row.${k}.${end}`}
                model={rowModel(c, end === "min" ? "Min" : "Max")}
                shown={t[end] * c.scale}
                taper={taperOf(c)}
                presets={syncPresets(c, bpm)}
                onChange={() => undefined}
                onCommit={(v) => patch({ [end]: Number((v / c.scale).toFixed(6)) }, end)}
              />
            ))}
            {spec.bipolar === true && <p className="cs-conn__note">Centre is 0: the source swings both ways around the knob.</p>}
          </div>
        )
      )}
      <div className="cs-conn__mode">
        <div className="cs-seg" role="group" aria-label={`Cable ${k} mode`}>
          <Key ctl={`cable.row.${k}.mode.add`} toggle on={t.mode === "add"} label="Adds" ariaLabel="Adds to the knob's own value" onClick={() => patch({ mode: "add" }, "mode")} />
          <Key ctl={`cable.row.${k}.mode.set`} toggle on={t.mode === "set"} label="Sets" ariaLabel="Sets the value, replacing the knob" onClick={() => patch({ mode: "set" }, "mode")} />
        </div>
        {t.mode === "add" && spec.kind !== "switch" && <Knob ctl={`cable.row.${k}.depth`} label="Depth" size="sm" value={t.depth * 100} spec={DEPTH_SPEC} onCommit={(v) => patch({ depth: v / 100 }, "depth")} onTouch={setTouched} />}
        <Key ctl={`cable.row.${k}.invert`} toggle on={t.invert} label="Invert" ariaLabel="Invert: the source works backwards" onClick={() => patch({ invert: !t.invert }, "invert")} />
        <Key ctl={`cable.row.${k}.on`} toggle on={t.on} label="On" ariaLabel={t.on ? "The cable is on. Tap to switch it off." : "The cable is off. Tap to switch it on."} onClick={() => patch({ on: !t.on }, t.on ? "off" : "on")} />
      </div>
      <div className="cs-seg" role="group" aria-label={`Cable ${k} curve`}>
        {ALL_CURVES.map((cv) => (
          <Key key={cv} ctl={`cable.row.${k}.curve.${cv}`} toggle on={t.curve === cv} label={CURVE_LABEL[cv]} onClick={() => patch({ curve: cv }, "curve")} />
        ))}
      </div>
      {smoothing && (
        <div className="cs-fx__row">
          <EntryField ctl={`cable.row.${k}.smooth`} model={smoothModel} shown={t.smoothMs} taper={taperOf(smoothModel)} onChange={() => undefined} onCommit={(v) => patch({ smoothMs: v }, "smoothing")} />
        </div>
      )}
    </li>
  );
}

export function CableSheet({ open, onClose, sources, home, startPicking, Select = "select", onOpenTarget }: { open: boolean; onClose: () => void; sources: ConnectionSource[]; home?: string; startPicking?: boolean; Select?: SelectControl; onOpenTarget?: (target: ConnectionTarget) => void }) {
  // Select the song, derive the name with useMemo: a selector that builds a new object on every call makes zustand re-render without end (React error 185).
  const song = useSynth((s) => s.song);
  const title = useMemo(() => (sources[0] === undefined ? "" : sourceName(song, sources[0]).replace(/ [XY]$/, "")), [song, sources]);
  if (!open || sources.length === 0) return null;
  return (
    <Sheet open onClose={onClose} label={`Cables from ${title}`} ctl="cable.sheet" tall title={<><Tape size="m">{title}</Tape><span className="cs-entry__sub">Cables</span></>}>
      <CableContent sources={sources} home={home} startPicking={startPicking} Select={Select} onOpenTarget={onOpenTarget} />
    </Sheet>
  );
}
