import { director } from "../../debug/director.ts";
import { create } from "zustand";
import { addressKey, NodeAddress as AddressSchema, type NodeAddress } from "@creation-studio/synth";
import { touchTarget, useLastTouched, targetKey, type MidiTarget } from "./lasttouched.ts";
import type { Gesture, ParamBridge } from "@creation-studio/plugin-ui";

export type Mapping = { address: NodeAddress; param: string; channel: number; controller: number; device?: string };
export const mappingKey = (address: NodeAddress, param: string) => `${addressKey(address)}:${param}`;
export type MappingStorage = Pick<Storage, "getItem" | "setItem">;
export function readMappings(storage?: MappingStorage): Mapping[] {
  try {
    const rows: unknown = JSON.parse(storage?.getItem("cs-midi-mappings-v1") ?? "[]");
    return Array.isArray(rows) ? rows.filter((m): m is Mapping => m && AddressSchema.safeParse(m.address).success && typeof m.param === "string" && Number.isInteger(m.channel) && m.channel >= 0 && m.channel < 16 && Number.isInteger(m.controller) && m.controller >= 0 && m.controller < 128) : [];
  } catch { return []; }
}
const viewerStorage = (): MappingStorage | undefined => { try { return typeof localStorage === "undefined" ? undefined : localStorage; } catch { return undefined; } };
export type Learning = { target: MidiTarget; mode: "move" | "modulate"; name: string; address?: NodeAddress; param?: string };
export const useMidiLearn = create<{ mappings: Mapping[]; previews: Record<string, number>; learning?: Learning }>(() => ({ mappings: readMappings(viewerStorage()), previews: {} }));
let bind: ((learn: Learning, device: string, channel: number, cc: number, value: number) => boolean) | undefined;
let forget: ((target: MidiTarget) => void) | undefined;
export function installMidiLearn(onBind: NonNullable<typeof bind>, onForget: NonNullable<typeof forget>) {
  bind = onBind; forget = onForget;
  return () => { bind = undefined; forget = undefined; };
}
export function armMidi(target: MidiTarget, mode: "move" | "modulate" = "move", name = "control") {
  useMidiLearn.setState({ learning: { target: structuredClone(target), mode, name, ...(target.kind === "param" ? { address: { owner: target.owner, patch: target.patch, node: target.node, ...(target.canvas ? { canvas: target.canvas } : {}) }, param: target.param } : {}) } });
}
export function linkLastTouched() {
  const { target, name } = useLastTouched.getState();
  if (!target) return false;
  armMidi(target, "move", name ?? (target.kind === "param" || target.kind === "strip" ? target.param : target.ref));
  return true;
}
export function learnMidi(address: NodeAddress, param: string, mode: "move" | "modulate" = "move") {
  touchTarget({ kind: "param", ...address, param }, param);
  armMidi({ kind: "param", ...address, param }, mode, param);
}
export function cancelMidiLearn() { useMidiLearn.setState({ learning: undefined }); }
export function forgetMidi(address: NodeAddress, param: string) {
  forget?.({ kind: "param", ...address, param });
  saveMappings(useMidiLearn.getState().mappings.filter((m) => mappingKey(m.address, m.param) !== mappingKey(address, param)));
  const learning = useMidiLearn.getState().learning;
  if (learning?.address && learning.param && mappingKey(learning.address, learning.param) === mappingKey(address, param)) cancelMidiLearn();
}
function saveMappings(mappings: Mapping[]) {
  useMidiLearn.setState({ mappings });
  try { if (!bind) viewerStorage()?.setItem("cs-midi-mappings-v1", JSON.stringify(mappings)); } catch { /* Private browsing can refuse storage; the mapping still works this session. */ }
}

/** Live gesture now, exactly one commit after 400 ms without a change. Clock injected for fixtures. */
export class RestGesture {
  private gesture?: Gesture;
  private last = 0;
  private journey?: string;
  private first = 0;
  private value = 0;
  constructor(private bridge: Pick<ParamBridge, "begin">, private param: string, private input?: string, private mapping?: string) {}
  move(value: number, now: number) {
    if (!this.gesture) {
      this.gesture = this.bridge.begin([this.param]); this.first = value;
      if (this.input) {
        this.journey = director.begin("cc", this.input);
        director.stage(this.journey, "input", true, this.input);
        director.stage(this.journey, "learn", true, this.mapping ?? this.param);
      }
    }
    this.gesture.set(this.param, value); this.value = value; this.last = now;
  }
  flush(now: number) {
    if (!this.gesture || now - this.last < 400) return false;
    const g = this.gesture, id = this.journey; this.gesture = undefined; this.journey = undefined;
    if (id) director.stage(id, "gesture", true, `${this.param}: ${this.first} → ${this.value}`);
    try {
      const result = g.commit();
      if (id) void Promise.resolve(result).then((ok) => { director.stage(id, "commit", ok !== false, "One undo step after 400 ms rest"); director.end(id); }).catch((e: unknown) => { director.stage(id, "commit", false, String(e)); director.end(id); });
    } catch (e) { if (id) { director.stage(id, "commit", false, String(e)); director.end(id); } }
    return true;
  }
  cancel() {
    this.gesture?.cancel(); this.gesture = undefined;
    if (this.journey) { director.stage(this.journey, "gesture", null, "Live value cancelled"); director.stage(this.journey, "commit", null, "Cancelled, no undo step"); director.end(this.journey); this.journey = undefined; }
  }
}
export function acceptLearn(channel: number, controller: number, device = "*", value = 0): boolean {
  const state = useMidiLearn.getState(), learning = state.learning;
  if (!learning) return false;
  if (bind && !bind(learning, device, channel, controller, value)) return true;
  if (learning.address && learning.param && learning.mode === "move") {
    const { address, param } = learning;
    saveMappings([...state.mappings.filter((m) => mappingKey(m.address, m.param) !== mappingKey(address, param)), { address, param, channel, controller, ...(device !== "*" ? { device } : {}) }]);
  }
  cancelMidiLearn();
  return true;
}

export function previewMidi(key: string, value: number | undefined) {
  const previews = { ...useMidiLearn.getState().previews };
  if (value === undefined) delete previews[key]; else previews[key] = value;
  useMidiLearn.setState({ previews });
}

export const useControllerPreview = (target: MidiTarget) => useMidiLearn((s) => s.previews[targetKey(target)]);
