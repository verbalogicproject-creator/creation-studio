import { ownerKey } from "@creation-studio/synth";
import type { Gesture } from "@creation-studio/plugin-ui";
import { synthStore, type SynthStore } from "../../pages/Synth/store.ts";
import { liveParam, setTouched } from "../../pages/Synth/audio.ts";
import { mixerStrips, planAction, mixLiveWrites, liveSendValue, sendTarget } from "../mixer/model.ts";
import type { BridgeEngine } from "../../pages/Synth/pluginbridge.ts";
import { sagIds } from "./ids.ts";

/** Adapter for the existing mixer's gestures; commits its existing command planner once. */
export function stripGesture(id: string, store: SynthStore = synthStore, engine: Pick<BridgeEngine, "live" | "touch"> = { live: liveParam, touch: setTouched }): { gesture: Gesture; param: string; get(): number } {
  const strip = mixerStrips(store.getState().song).find((s) => id.startsWith(`${sagIds.strip(ownerKey(s.owner), "")}`));
  if (!strip) throw new Error("Unknown mixer strip.");
  const param = id.slice(sagIds.strip(ownerKey(strip.owner), "").length);
  const bus = param.startsWith("sendLevel/") ? param.slice(10) : undefined;
  const send = bus ? strip.sends.find((s) => s.bus === bus) : undefined;
  if (param !== "pan" && param !== "volDb" && !send) throw new Error("Only fader, pan and existing send levels take a numeric gesture.");
  const initial = param === "pan" ? strip.pan : param === "volDb" ? strip.volDb : send!.levelDb;
  const songId = store.getState().song.id;
  let value = initial, open = true;
  engine.touch(true);
  const live = (v: number) => {
    if (bus) { const applied = liveSendValue(strip, bus, v); if (applied !== undefined) engine.live(sendTarget(strip.owner, bus), applied); }
    else for (const write of mixLiveWrites(store.getState().song, strip.owner, param === "pan" ? "pan" : "gainDb", v)) engine.live(write.target, write.value);
  };
  const close = () => { open = false; engine.touch(false); };
  const gesture: Gesture = {
    set(p, v) {
      if (!open || p !== param || !Number.isFinite(v) || v < (param === "pan" ? -1 : -96) || v > (param === "pan" ? 1 : bus ? 12 : 6)) throw new Error("Mixer gesture value is out of range.");
      value = v; live(v);
    },
    commit() {
      if (!open) return false;
      if (store.getState().song.id !== songId) { gesture.cancel(); return false; }
      const plan = planAction(store.getState().song, bus ? { type: "send", owner: strip.owner, bus, change: { levelDb: value } } : { type: "mix", owner: strip.owner, patch: { [param]: value } });
      if (plan.problem || !store.getState().edit(`Desk ${strip.name} ${param}`, plan.commands, "agent")) { gesture.cancel(); return false; }
      close(); return true;
    },
    cancel() { if (open) { live(initial); close(); } },
  };
  return { gesture, param, get: () => value };
}
