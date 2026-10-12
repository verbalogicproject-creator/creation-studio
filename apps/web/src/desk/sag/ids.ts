import { addressKey, type WindowRef } from "@creation-studio/synth";
export { sagIds } from "@creation-studio/plugin-ui";

/** Ref identity excludes random window UUIDs and every layout fact. */
export function windowRefKey(ref: WindowRef): string | undefined {
  if (ref.kind === "song") return undefined;
  if (ref.kind === "node") return addressKey(ref.address);
  return ref.id;
}
