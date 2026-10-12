import type { ConnectionSource, Song } from "@creation-studio/synth";
import { sourceName } from "../../pages/Synth/bay.ts";
import { sourceAnchor } from "./anchors.ts";

/** Output jacks beside the source controls in their owning window; dragging edits only song.connections. */
export function SourcePorts({ song, sources }: { song: Song; sources: readonly ConnectionSource[] }) {
  const unique = [...new Map(sources.map((source) => [sourceAnchor(source), source])).values()];
  return <div className="desk-source-ports" aria-label="Cable output ports">{unique.map((source) => <span className="desk-source-port" key={sourceAnchor(source)}><span data-port={sourceAnchor(source)} title={`Drag ${sourceName(song, source)} to a parameter port`} />{sourceName(song, source)}</span>)}</div>;
}
