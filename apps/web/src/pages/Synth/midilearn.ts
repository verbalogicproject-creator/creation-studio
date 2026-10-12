import { director } from "../../debug/director.ts";
import { create } from "zustand";
import { addressKey, NodeAddress as AddressSchema, type NodeAddress } from "@creation-studio/synth";
import type { Gesture, ParamBridge } from "@creation-studio/plugin-ui";

export type Mapping = { address: NodeAddress; param: string; channel: number; controller: number };
export const mappingKey = (address: NodeAddress, param: string) => `${addressKey(address)}:${param}`;
export type MappingStorage = Pick<Storage, "getItem" | "setItem">;
export function readMappings(storage?: MappingStorage): Mapping[] {
  try {
    const rows: unknown = JSON.parse(storage?.getItem("cs-midi-mappings-v1") ?? "[]");
    return Array.isArray(rows) ? rows.filter((m): m is Mapping => m && AddressSchema.safeParse(m.address).success && typeof m.param === "string" && Number.isInteger(m.channel) && m.channel >= 0 && m.channel < 16 && Number.isInteger(m.controller) && m.controller >= 0 && m.controller < 128) : [];
  } catch { return []; }
}
const viewerStorage = (): MappingStorage | undefined => { try { return typeof localStorage === "undefined" ? undefined : localStorage; } catch { return undefined; } };
export const useMidiLearn = create<{ mappings: Mapping[]; previews: Record<string, number>; learning?: { address: NodeAddress; param: string } }>(() => ({ mappings: readMappings(viewerStorage()), previews: {} }));
export function learnMidi(address: NodeAddress, param: string) { useMidiLearn.setState({ learning: { address, param } }); }
export function forgetMidi(address: NodeAddress, param: string) {
  saveMappings(useMidiLearn.getState().mappings.filter((m) => mappingKey(m.address, m.param) !== mappingKey(address, param)));
  if (useMidiLearn.getState().learning && mappingKey(useMidiLearn.getState().learning!.address, useMidiLearn.getState().learning!.param) === mappingKey(address, param)) useMidiLearn.setState({ learning: undefined });
}
function saveMappings(mappings: Mapping[]) {
  useMidiLearn.setState({ mappings });
  try { viewerStorage()?.setItem("cs-midi-mappings-v1", JSON.stringify(mappings)); } catch { /* Private browsing can refuse storage; the mapping still works this session. */ }
}

/** Live gesture now, exactly one commit after 400 ms without a change. Clock injected for fixtures. */
export class RestGesture {
  private gesture?: Gesture;
  private last = 0;
  private journey?: string;
  private first = 0;
  private value = 0;
  constructor(private bridge: ParamBridge, private param: string, private input?: string, private mapping?: string) {}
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
export function acceptLearn(channel: number, controller: number): boolean {
  const state = useMidiLearn.getState(), target = state.learning;
  if (!target) return false;
  saveMappings([...state.mappings.filter((m) => mappingKey(m.address, m.param) !== mappingKey(target.address, target.param)), { ...target, channel, controller }]);
  useMidiLearn.setState({ learning: undefined });
  return true;
}

export function previewMidi(key: string, value: number | undefined) {
  const previews = { ...useMidiLearn.getState().previews };
  if (value === undefined) delete previews[key]; else previews[key] = value;
  useMidiLearn.setState({ previews });
}
