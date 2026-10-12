import type { Graph } from "@creation-studio/glassbox";
import type { Song } from "../../schema/song.ts";
import type { CopilotContext } from "./context.ts";
import type { PresetRef } from "./overlay.ts";
import { retrieve, type Hit, type Retrieval } from "./retrieve.ts";

export type Clarify = { problem: string; kind: "clarify"; candidates: Hit[] };
/** Always uses admitted retrieval; the Glassbox candidate flag is never a Copilot option. */
export function gate(graph: Graph, song: Song, request: string, context?: CopilotContext, presets?: readonly PresetRef[]): Retrieval | Clarify {
  const result = retrieve(graph, request, { song, context, presets });
  if (!result.evidence.ok) return { problem: "Which track, module or parameter do you mean? Name one in this song or choose a candidate.", kind: "clarify", candidates: result.hits.slice(0, 3) };
  return result;
}
