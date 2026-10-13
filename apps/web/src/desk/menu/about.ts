// The static text of the Help windows: the version, the credits, the licence notices and the latest news. Plain data so a
// test can read it and a later build can replace a line without touching a window.
import { APP_NAME } from "../../brand.ts";

type Env = { VITE_APP_VERSION?: string; VITE_GIT_HASH?: string };
/** The version line: a release version and a short git hash when the build was given them (`VITE_APP_VERSION`, `VITE_GIT_HASH`), else a development build. */
export function versionLine(env: Env = (import.meta as unknown as { env?: Env }).env ?? {}): string {
  const version = env.VITE_APP_VERSION?.trim(), hash = env.VITE_GIT_HASH?.trim();
  if (version) return hash ? `${version} (${hash.slice(0, 7)})` : version;
  return hash ? `development build (${hash.slice(0, 7)})` : "development build";
}

export const CREDITS: readonly string[] = [
  `${APP_NAME} is a private studio for music, voice, images and video scoring, built by its owner with Claude and other AI helpers.`,
  "The Synth tab runs Faust modules in a shared-memory audio engine; music generation uses Google Lyria and optional local models.",
];
export type LicenceNotice = { name: string; licence: string; note: string };
/** The licences of the parts that ship. Every module's own licence is also recorded in its descriptor. */
export const LICENCES: readonly LicenceNotice[] = [
  { name: "Faust", licence: "LGPL-2.1-or-later with the Faust exception", note: "The DSP compiler and libraries behind the modules. The exception lets generated code ship under another licence." },
  { name: "SADIE II HRIRs", licence: "Creative Commons Attribution 4.0", note: "The head responses of the KU100 dummy head behind the 3D Delay and Space 3D (University of York)." },
  { name: "Signalsmith Stretch", licence: "MIT", note: "Pitch-keeping time-stretch for audio patterns." },
  { name: "STK instruments", licence: "STK 4.3", note: "Several instrument models derive from the Synthesis ToolKit." },
  { name: "MiniMax-Music3", licence: "Its own licence", note: "Used only if installed on this machine, as a local generator. It is never bundled." },
];
export type News = { date: string; title: string; text: string };
/** The latest headlines from HANDOFF.md (2026-10-13). */
export const NEWS: readonly News[] = [
  { date: "2026-10-13", title: "Fractal Creation Studio", text: "The studio has a name and a logo, and a conventional File, Edit and Help menu." },
  { date: "2026-10-13", title: "Chain Canvas", text: "One Faust program per effect chain, compiled in its own process, with macros, loop cables and five factory chains." },
  { date: "2026-10-13", title: "GPU service", text: "Local models (ACE-Step, MiniMax Music 3, Demucs) run one at a time behind a GPU broker." },
  { date: "2026-10-12", title: "The FX wave", text: "3D Delay, Pro Gate, Pro Multiband and Autopan join Pro EQ, Pro Filter, Pro Comp and Drive." },
  { date: "2026-10-12", title: "Wavetable", text: "Four LFOs with drawn shapes, a second filter and a live cycle view." },
];
