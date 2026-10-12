import type { Song } from "@creation-studio/synth";
import { cableSourceChoices } from "../panels/model.ts";
import { SourcePorts } from "./SourcePorts.tsx";

export function SourceShelf({ song, channel, onNew, zIndex }: { song: Song; channel?: string; onNew(kind: "lfo" | "random"): void; zIndex: number }) {
  const choices = cableSourceChoices(song);
  const groups = [undefined, ...song.channels.map((c) => c.id)];
  const track = song.channels.find((c) => c.id === channel);
  return <aside className="desk-source-shelf" aria-label="Wiring sources" style={{ zIndex }}>
    <div className="desk-source-shelf-new"><span>{track ? `New on ${track.name}` : "Focus a track to add a source"}</span>
      <button type="button" disabled={!track} onClick={() => onNew("lfo")}>New LFO</button>
      <button type="button" disabled={!track} onClick={() => onNew("random")}>New Random</button>
    </div>
    <div className="desk-source-shelf-groups">{groups.map((id) => {
      const sources = choices.filter((c) => c.home === id).map((c) => c.source);
      return sources.length ? <section key={id ?? "song"} aria-label={song.channels.find((c) => c.id === id)?.name ?? "Song and surface"}>
        <strong>{song.channels.find((c) => c.id === id)?.name ?? "Song and surface"}</strong><SourcePorts song={song} sources={sources} />
      </section> : null;
    })}</div>
  </aside>;
}
