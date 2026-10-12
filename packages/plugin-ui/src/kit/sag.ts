import { portAnchor } from "../bridge.ts";

/** Shared mint: hosts re-export it; the kit never imports a host. */
export const sagIds = {
  parameter: (address: string, param: string) => `p:${portAnchor(address, param)}`,
  strip: (owner: string, param: string) => `s:${owner}/${param}`,
  command: (command: string) => `c:${command}`,
  face: (action: string, address: string, ref?: string | number) => `c:face.${action}:${address}${ref === undefined ? "" : `#${ref}`}`,
  windowAction: (action: string, type: string, ref?: string) => `c:window.${action}:${type}${ref ? `:${ref}` : ""}`,
  window: (type: string, ref?: string) => `w:${type}${ref ? `:${ref}` : ""}`,
  browser: (section: string, id: string) => `b:${section}:${id}`,
  source: (anchor: string) => `src:${anchor}`,
};
export const parameterAttributes = (address: string, param: string) => ({ "data-sag-id": sagIds.parameter(address, param) });

// Revealing a selected band/pad/operator changes view state only. The bridge remains the
// only write path; this event cannot edit the song or make a note sound.
export const SAG_REVEAL = "studio-sag-reveal";
