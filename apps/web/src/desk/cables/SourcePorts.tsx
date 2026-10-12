import { sagIds } from "../sag/ids.ts";
import type { ConnectionSource, Song } from "@creation-studio/synth";
import { sourceName } from "../../pages/Synth/bay.ts";
import { sourceAnchor } from "./anchors.ts";
import { COLOURS, portShape } from "./geometry.ts";

/** Output jacks beside the source controls in their owning window; dragging edits only song.connections. */
export function SourcePorts({ song, sources }: { song: Song; sources: readonly ConnectionSource[] }) {
  const unique = [...new Map(sources.map((source) => [sourceAnchor(source), source])).values()];
  return <div className="desk-source-ports" aria-label="Cable output ports">{unique.map((source) => <span className="desk-source-port" key={sourceAnchor(source)} style={{ color: COLOURS[source.kind] }}><span data-sag-id={sagIds.source(sourceAnchor(source))} data-port={sourceAnchor(source)} data-port-role="source" data-port-shape={portShape(source.kind)} role="button" tabIndex={0} aria-label={sourceName(song, source).replace(/\u00b7/g, ",")} title={`Drag ${sourceName(song, source).replace(/\u00b7/g, ",")} to a parameter port`} />{sourceName(song, source).replace(/\u00b7/g, ",")}</span>)}</div>;
}
