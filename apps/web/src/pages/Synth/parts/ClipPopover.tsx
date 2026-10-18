// Exact values for the same clip controls used by the playlist handles (R9).
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { bpmAt, type Command, type Song } from "@creation-studio/synth";
import { blocksUsing, clipFade, clipLevelCommand, fadePoints, makeUniqueBlock, patternOf, type ClipLevelChange } from "../playlist.ts";
import { modeOf, pitchOf, setStretchCommand } from "../stretchmode.ts";

export type ClipPropertyChange = ClipLevelChange & {
  offset?: number; srcIn?: number; srcOut?: number | null; loop?: boolean;
  mode?: "tape" | "stretch"; semitones?: number; sourceBpm?: number;
};
/** A property change is one envelope, including copy-on-write for source settings. */
export function clipPropertyCommands(song: Song, lane: string, id: string, change: ClipPropertyChange): Command[] {
  const block = song.lanes.find((l) => l.id === lane)?.blocks.find((b) => b.id === id);
  const pattern = block && patternOf(song, block.pattern);
  if (!block || pattern?.kind !== "audio") return [];
  const out: Command[] = [];
  const { gainDb, fadeIn, fadeOut } = change;
  const levels: ClipLevelChange = { ...(gainDb !== undefined ? { gainDb } : {}), ...(fadeIn !== undefined ? { fadeIn } : {}), ...(fadeOut !== undefined ? { fadeOut } : {}) };
  if (Object.keys(levels).length) out.push(clipLevelCommand(lane, id, levels));
  if (change.offset !== undefined) out.push({ op: "update", coll: `lanes/${lane}/blocks`, id, patch: { offset: change.offset } });
  const patch: Record<string, unknown> = {};
  for (const key of ["srcIn", "srcOut", "loop"] as const) if (change[key] !== undefined) patch[key] = change[key];
  if (change.mode !== undefined || change.semitones !== undefined || change.sourceBpm !== undefined) {
    const cmd = setStretchCommand(song, pattern, change);
    if (cmd.op === "update") Object.assign(patch, cmd.patch);
    if (change.sourceBpm !== undefined) patch.stretch = { ...pattern.stretch, sourceBpm: change.sourceBpm, mode: change.mode ?? modeOf(pattern), semitones: change.semitones ?? pitchOf(pattern) };
  }
  if (Object.keys(patch).length) {
    const unique = blocksUsing(song, pattern.id) > 1 ? makeUniqueBlock(song, lane, id) : undefined;
    if (unique) out.push(unique.command);
    out.push({ op: "update", coll: "patterns", id: unique?.pattern ?? pattern.id, patch });
  }
  return out;
}

function ExactNumber({ label, ctl, value, min, max, step = "any", optional, onSet }: {
  label: string; ctl: string; value: number | undefined; min: number; max?: number; step?: number | "any"; optional?: boolean; onSet: (n: number | null) => void;
}) {
  const [text, setText] = useState(value === undefined ? "" : String(value));
  useEffect(() => setText(value === undefined ? "" : String(value)), [value]);
  return <label>{label}<input type="number" inputMode="decimal" data-ctl={ctl} aria-label={label} min={min} max={max} step={step} value={text}
    placeholder={optional ? "End of file" : undefined} onChange={(e) => setText(e.target.value)}
    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
    onBlur={() => {
      const number = text === "" ? null : Number(text);
      if (number === null && optional) { if (value !== undefined) onSet(null); return; }
      // Out of range is clamped to the nearest allowed value and committed (Grok, pre-G06 review), not silently reverted.
      if (number !== null && Number.isFinite(number)) {
        const clamped = Math.min(max ?? Infinity, Math.max(min, number));
        setText(String(clamped));
        if (clamped !== value) onSet(clamped);
      } else setText(value === undefined ? "" : String(value));
    }} /></label>;
}

export function ClipPopover({ song, lane, block: id, anchor, onClose, edit, onBake }: {
  song: Song; lane: string; block: string; anchor?: HTMLElement | null; onClose: () => void;
  edit: (label: string, commands: Command[]) => void; onBake: () => void;
}) {
  const [doc, setDoc] = useState<Document>();
  const panel = useRef<HTMLDivElement>(null);
  const anchorRect = useRef<DOMRect | null>(null);
  if (anchorRect.current === null) anchorRect.current = anchor?.getBoundingClientRect() ?? null;
  const close = useRef(onClose); close.current = onClose;
  const block = song.lanes.find((l) => l.id === lane)?.blocks.find((b) => b.id === id);
  const pattern = block && patternOf(song, block.pattern);
  useEffect(() => { if (!block || pattern?.kind !== "audio") close.current(); }, [block, pattern]);
  useEffect(() => {
    if (!doc) return;
    const opener = doc.activeElement && "focus" in doc.activeElement ? doc.activeElement as HTMLElement : undefined;
    panel.current?.querySelector<HTMLElement>("input, button")?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close.current(); return; }
      if (e.key !== "Tab") return;
      const nodes = [...(panel.current?.querySelectorAll<HTMLElement>("input, select, button:not([disabled])") ?? [])];
      const first = nodes[0], last = nodes.at(-1);
      if (e.shiftKey && doc.activeElement === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); first?.focus(); }
    };
    doc.addEventListener("keydown", key, true);
    return () => { doc.removeEventListener("keydown", key, true); if (opener?.isConnected) opener.focus(); };
  }, [doc]);
  if (!block || pattern?.kind !== "audio") return null;
  const change = (value: ClipPropertyChange) => edit("Clip properties", clipPropertyCommands(song, lane, id, value));
  const rect = anchorRect.current;
  const win = doc?.defaultView;
  const left = Math.max(8, Math.min(rect?.left ?? 24, (win?.innerWidth ?? 380) - 356));
  const top = Math.max(8, Math.min(rect?.bottom ?? 40, (win?.innerHeight ?? 700) - 560));
  return <><span hidden ref={(el) => { if (el && el.ownerDocument !== doc) setDoc(el.ownerDocument); }} />{doc && createPortal(<>
    <div className="cs-clip-popover__scrim" data-ctl="playlist.clip.properties.scrim" onPointerDown={(e) => { e.preventDefault(); onClose(); }} />
    <div ref={panel} className="cs-clip-popover" data-ctl="playlist.clip.properties" role="dialog" aria-modal="true" aria-label="Audio clip properties" style={{ left, top }}>
      <div className="cs-clip-popover__head"><strong>{pattern.name || "Audio clip"}</strong><button type="button" aria-label="Close clip properties" data-ctl="playlist.clip.properties.close" onClick={onClose}>×</button></div>
      <ExactNumber label="Gain (dB)" ctl="playlist.clip.gain" value={block.gainDb ?? 0} min={-60} max={12} step={0.1} onSet={(v) => change({ gainDb: v })} />
      {(["fadeIn", "fadeOut"] as const).map((side) => {
        const fade = block[side], label = side === "fadeIn" ? "Fade in" : "Fade out";
        return <fieldset key={side}><legend>{label}</legend>
          <ExactNumber label={`${label} (beats)`} ctl={`playlist.clip.${side}.beats`} value={fade?.beats ?? 0} min={0} max={Math.min(4096, block.length - (block[side === "fadeIn" ? "fadeOut" : "fadeIn"]?.beats ?? 0))} onSet={(v) => change({ [side]: clipFade(block, side, v ?? 0) })} />
          <label>{label} curve<select data-ctl={`playlist.clip.${side}.curve`} aria-label={`${label} curve`} value={fade?.curve ?? "lin"} disabled={!fade}
            onChange={(e) => { if (fade) change({ [side]: { ...fade, curve: e.target.value as "lin" | "eq" | "exp" } }); }}>
            <option value="lin">Linear</option><option value="eq">Equal power</option><option value="exp">Exponential</option>
          </select></label>
          <svg viewBox="0 0 100 40" className="cs-clip-popover__curve" aria-hidden="true"><polyline points={fadePoints(fade ?? { beats: 1 }, side)} fill="none" /></svg>
        </fieldset>;
      })}
      <button type="button" data-ctl="playlist.clip.reset" onClick={() => change({ gainDb: null, fadeIn: null, fadeOut: null })}>Reset gain and fades</button>
      <fieldset><legend>Source window</legend>
        <ExactNumber label="Offset (beats)" ctl="playlist.clip.offset" value={block.offset} min={0} onSet={(v) => { if (v !== null) change({ offset: v }); }} />
        <ExactNumber label="Source in (seconds)" ctl="playlist.clip.srcIn" value={pattern.srcIn} min={0} max={pattern.srcOut !== undefined ? pattern.srcOut - 0.000001 : undefined} onSet={(v) => { if (v !== null) change({ srcIn: v }); }} />
        <ExactNumber label="Source out (seconds)" ctl="playlist.clip.srcOut" value={pattern.srcOut} min={pattern.srcIn + 0.000001} optional onSet={(v) => change({ srcOut: v })} />
        <label>Loop<input type="checkbox" data-ctl="playlist.clip.loop" checked={pattern.loop} onChange={(e) => change({ loop: e.target.checked })} /></label>
      </fieldset>
      <fieldset><legend>Tempo and pitch</legend>
        <label>Playback<select data-ctl="playlist.clip.stretch" aria-label="Playback mode" value={modeOf(pattern)} onChange={(e) => change({ mode: e.target.value as "tape" | "stretch" })}><option value="tape">Tape</option><option value="stretch">Stretch (keep pitch)</option></select></label>
        <ExactNumber label="Source tempo (BPM)" ctl="playlist.clip.sourceBpm" value={pattern.stretch?.sourceBpm ?? bpmAt(song.tempo, 0)} min={1} onSet={(v) => { if (v !== null) change({ sourceBpm: v }); }} />
        <ExactNumber label="Pitch (semitones)" ctl="playlist.clip.pitch" value={pitchOf(pattern)} min={-24} max={24} step={1} onSet={(v) => { if (v !== null) change({ semitones: v }); }} />
        <button type="button" data-ctl="playlist.clip.bake" onClick={onBake}>Bake to tempo</button>
      </fieldset>
    </div>
  </>, doc.querySelector(".cs-app") ?? doc.body)}</>;
}
