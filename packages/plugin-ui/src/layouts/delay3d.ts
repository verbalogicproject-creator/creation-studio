import type { Item, LayoutMap } from "./types.ts";

export const DELAY3D_SYNC = ["ms / Hz", "1/4", "1/4 dotted", "1/8", "1/8 dotted", "1/16", "1/16 dotted", "1/8 triplet", "1/4 triplet", "1/2", "1/16 triplet"];
const item = (param: string, label: string, percent = false): Item => ({ param, label, ...(percent ? { percent } : {}) });
export const DELAY3D_LAYOUT: LayoutMap = {
  module: "delay3d",
  quick: [item("mix", "Mix", true), item("feedback", "Feedback", true)],
  plates: [
    { id: "time", title: "Time & taps", items: [
      { param: "sync", label: "Time sync", control: "stepper", choices: DELAY3D_SYNC }, item("time_ms", "Time"), item("tap_count", "Tap count"),
      ...[1, 2, 3, 4].flatMap((n) => [item(`tap${n}_mult`, `Tap ${n} time ×`), item(`tap${n}_level`, `Tap ${n} level`), item(`tap${n}_az`, `Tap ${n} angle`), item(`tap${n}_dist`, `Tap ${n} distance`, true)]),
    ] },
    { id: "loop", title: "Loop", items: [item("feedback", "Feedback", true), { param: "fb_route", label: "Route", control: "steps", choices: ["Ping-pong", "Circular", "Parallel"] }, item("fb_lowpass", "Low-pass"), item("fb_highpass", "High-pass"), item("drive", "Drive", true), item("tone", "Tone", true), item("diffusion", "Diffusion", true)] },
    { id: "space", title: "Space", items: [item("spread", "Spread"), item("orbit_depth", "Orbit depth"), item("orbit_rate", "Orbit rate"), { param: "orbit_sync", label: "Orbit sync", control: "stepper", choices: DELAY3D_SYNC }, item("width", "Width"), { param: "mode", label: "Listening mode", control: "steps", choices: ["Headphones", "Speakers"] }] },
    { id: "output", title: "Output", items: [item("duck", "Duck", true), item("duck_release", "Duck release"), item("mix", "Mix", true), item("level", "Return level")] },
  ],
};
