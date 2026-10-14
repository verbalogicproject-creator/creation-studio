import { nodeAt, specOf as conversionSpec, STRIP_SPECS, MACRO_SPEC, type Song, type Command, type ConnectionTarget } from "@creation-studio/synth";
import { targetKey, type MidiTarget } from "../../pages/Synth/lasttouched.ts";
import { specOf } from "../catalog.ts";
import { engineTargetOf } from "../../pages/Synth/pluginbridge.ts";
import { macrosOf, macroValueCommand } from "../../pages/Synth/macros.ts";
import { targetBase } from "../../pages/Synth/bay.ts";
import { planAction, mixerStrips, mixLiveWrites, stripTarget, sendTarget, liveSendValue } from "../mixer/model.ts";
import { session } from "../../pages/Synth/session.ts";

/** Resolves only current, editable targets. Global links may name targets absent from this song. */
export function midiTarget(song: Song, target: MidiTarget) {
  if (target.kind === "param") {
    const address = { owner: target.owner, patch: target.patch, node: target.node, ...(target.canvas ? { canvas: target.canvas } : {}) };
    const node = nodeAt(song, address), spec = node && specOf(node.module.id), p = spec?.params.find((p) => p.name === target.param);
    const engine = engineTargetOf(song, address, target.param);
    if (!node || !spec || !p?.caps.editable || p.caps.readOnly || p.caps.hostOwned || p.caps.noteDriven || !engine || (engine.target.kind !== "instrument" && engine.target.kind !== "insert")) return;
    const cable: ConnectionTarget = engine.target;
    return { target, address, spec, converter: conversionSpec({ ...p, curve: p.curve === "log" ? "log" : "lin" }), base: node.state.params[target.param] ?? p.default,
      cable, preview: (value: number) => session.controllerParam(engine.target, value), hold: (on: boolean) => session.controllerHold(engine.key, engine.target.param, on),
      commands: (value: number): Command[] => [{ op: "set_params", address, params: { [target.param]: value } }] };
  }
  const cable: ConnectionTarget = target;
  if (target.kind === "strip") {
    const strip = mixerStrips(song).find((s) => s.id === target.owner);
    if (!strip || (target.param === "sendLevel" && !strip.sends.some((s) => s.bus === target.bus))) return;
    const base = target.param === "sendLevel" ? strip.sends.find((s) => s.bus === target.bus)!.levelDb : target.param === "volDb" ? strip.volDb : strip.pan;
    const key = target.param === "sendLevel" ? `${target.owner}/send/${target.bus}` : `${target.owner}/strip`;
    const param = target.param === "pan" ? "pan" : "gainDb";
    return { target, cable, converter: STRIP_SPECS[target.param], base, hold: (on: boolean) => session.controllerHold(key, param, on), preview(value: number) {
      if (target.param === "volDb") for (const w of mixLiveWrites(song, strip.owner, "gainDb", value)) session.controllerParam(w.target, w.value);
      else if (target.param === "pan") session.controllerParam(stripTarget(strip.owner, "pan"), value);
      else { const v = liveSendValue(strip, target.bus!, value); if (v !== undefined) session.controllerParam(sendTarget(strip.owner, target.bus!), v); }
    }, commands: (value: number): Command[] => planAction(song, target.param === "sendLevel" ? { type: "send", owner: strip.owner, bus: target.bus!, change: { levelDb: value } } : { type: "mix", owner: strip.owner, patch: { [target.param]: value } }).commands };
  }
  if (target.kind === "control") {
    const control = song.surface.controls.find((c) => c.id === target.ref);
    if (!control || control.type === "shape") return;
  } else if (!macrosOf(song, target.channel).some((m) => m.id === target.ref)) return;
  const source = target;
  return { target, cable, converter: MACRO_SPEC, base: targetBase(song, target) ?? 0,
    preview: (value: number) => session.controllerSource(source, value), hold: (on: boolean) => session.controllerSourceHold(source, on),
    commands: (value: number): Command[] => target.kind === "control" ? [{ op: "update", coll: "surface/controls", id: target.ref, patch: { value } }] : [macroValueCommand(song, target.channel, target.ref, value)!] };
}
export const targetName = (t: MidiTarget) => t.kind === "param" || t.kind === "strip" ? t.param : t.ref;
export { targetKey };

/** A descriptor-backed fallback for menus/recording before the page descriptor cache is warm. */
export function midiTargetEntry(_song: Song, info: NonNullable<ReturnType<typeof midiTarget>>) {
  const p = info.spec?.params.find((p) => p.name === targetName(info.target));
  return { target: info.cable, param: { name: targetName(info.target), address: targetKey(info.target), type: "slider" as const,
    min: info.converter.min, max: info.converter.max, default: info.base, step: info.converter.step ?? 0, unit: p?.unit, curve: p?.curve === "log" ? "log" as const : "lin" as const } };
}

export function targetLabel(song: Song, target: MidiTarget): string {
  if (target.kind === "control") return song.surface.controls.find((c) => c.id === target.ref)?.name || "Surface control";
  if (target.kind === "macro") return `${song.channels.find((c) => c.id === target.channel)?.name ?? "Track"} ${macrosOf(song, target.channel).find((m) => m.id === target.ref)?.name ?? "Macro"}`;
  const owner = target.kind === "strip" ? target.owner : target.owner.kind === "master" ? "master" : target.owner.id;
  const name = owner === "master" ? "Master" : [...song.channels, ...song.buses].find((c) => c.id === owner)?.name ?? "Track";
  if (target.kind === "strip") return `${name} ${target.param === "volDb" ? "volume" : target.param === "pan" ? "pan" : `send to ${song.buses.find((b) => b.id === target.bus)?.name ?? "bus"}`}`;
  const node = nodeAt(song, target), spec = node && specOf(node.module.id);
  return `${name} ${spec?.name ?? "Plugin"} ${spec?.params.find((p) => p.name === target.param)?.label ?? target.param}`;
}
