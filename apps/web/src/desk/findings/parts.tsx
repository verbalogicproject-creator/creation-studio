// The fact chip, the status mark and openGlassbox are the Glassbox window's shared parts; the findings review uses them
// directly, so a chip here opens the Glassbox at that node.
import { nameOf } from "./model.ts";

export { FactChip } from "../glassbox/FactChip.tsx";
export { StatusMark } from "../glassbox/StatusMark.tsx";
export { openGlassbox } from "../workspace.ts";
export const aboutChips = (about: readonly string[]) => about.map((id) => ({ id, name: nameOf(id) }));
