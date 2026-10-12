import { addressKey, ownerKey, type ConnectionSource, type ConnectionTarget, type OwnerRef, type Song } from "@creation-studio/synth";
import { portAnchor } from "@creation-studio/plugin-ui";
import { cableTargetAddress } from "../panels/model.ts";

/** Source jacks: source:<kind>:<channel or _>:<ref>. Shape refs append /<layer>/<axis>;
 * XY control Y appends /y. IDs contain no slash, so these suffixes are unambiguous.
 * Sources are resolved from the song, never parsed by splitting colon-containing IDs.
 */
export function sourceAnchor(s: ConnectionSource): string {
  return `source:${s.kind}:${"channel" in s ? s.channel : "_"}:${s.ref}${s.kind === "shape" ? `/${s.layer}/${s.axis}` : s.kind === "control" && s.axis === "y" ? "/y" : ""}`;
}
/** Strips have no module node: use ownerKey/strip#param (sendLevel/<bus> for sends).
 * Module targets use addressKey#param, exactly as the plugin kit's Port.
 */
export const stripAnchor = (owner: OwnerRef, param: string, bus?: string) => portAnchor(`${ownerKey(owner)}/strip`, `${param}${bus ? `/${bus}` : ""}`);
export function targetAnchor(song: Song, target: ConnectionTarget): string | undefined {
  if (target.kind === "macro") return sourceAnchor({ kind: "macro", channel: target.channel, ref: target.ref });
  if (target.kind === "control") return sourceAnchor({ kind: "control", ref: target.ref });
  if (target.kind === "strip") {
    const owner: OwnerRef = target.owner === "master" ? { kind: "master" } : song.channels.some((c) => c.id === target.owner) ? { kind: "channel", id: target.owner } : { kind: "bus", id: target.owner };
    return stripAnchor(owner, target.param, target.bus);
  }
  const address = cableTargetAddress(song, target);
  return address && portAnchor(addressKey(address), target.param);
}
