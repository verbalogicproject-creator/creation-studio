// The window bodies (DK3 step 0): what each built window type shows. Lanes register their bodies in their own file under
// `windows/` (editors: lane B, mixer: lane A, plugins: the Faces lane), so no lane edits Desk.tsx; `windows/index.ts`
// imports them all. A registry window is "built" exactly when it has a body here (bodies.test.ts).
import type { ComponentType } from "react";
import type { WindowState } from "@creation-studio/synth";
import type { WindowType } from "./registry.ts";

/** A body gets its window (its id, its `ref`: the channel, node or pattern it shows, its scale). */
export type WindowBodyProps = { window: WindowState };
export type WindowBody = ComponentType<WindowBodyProps>;

const bodies = new Map<string, WindowBody>();

export function registerBody(type: WindowType, body: WindowBody) {
  if (bodies.has(type)) throw new Error(`The ${type} window already has a body.`);
  bodies.set(type, body);
}

export const bodyFor = (type: string): WindowBody | undefined => bodies.get(type);
export const registeredBodies = (): string[] => [...bodies.keys()];
