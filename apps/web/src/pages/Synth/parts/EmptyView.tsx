// The views that aren't built yet: a dashed box with a tape headline, one plain sentence about
// what will be there, and one key back to the Rack.
import { Key } from "../controls/Key.tsx";
import { Tape } from "../controls/Tape.tsx";
import type { ViewId } from "./ViewNav.tsx";

const TEXT: Record<Exclude<ViewId, "rack">, { title: string; text: string }> = {
  playlist: { title: "Playlist", text: "The playlist will lay your patterns out as blocks on lanes, so a whole song can be arranged here. It is not built yet." },
  mixer: { title: "Mixer", text: "The mixer will show every channel as a strip with volume, pan, inserts and sends, plus the master. It is not built yet; until then each Rack row has a volume fader." },
  roll: { title: "Piano roll", text: "The Roll is built; this text is only here for the view list." },
  drums: { title: "Drums", text: "The Drums view shows the Drum Kit. It is built; this text is only here for the view list." },
  patch: { title: "Patch", text: "The patch view will show your modules as boxes with cables between them, so you can rewire the sound. It is not built yet." },
  fx: { title: "High-quality FX", text: "The FX editor is built; this text is only here for the view list." },
  mod: { title: "Macros", text: "The Macros view is built; this text is only here for the view list." },
};

export function EmptyView({ id, onRack }: { id: Exclude<ViewId, "rack">; onRack: () => void }) {
  const t = TEXT[id];
  return (
    <section className="cs-empty" data-ctl={`view.${id}`} aria-label={t.title}>
      <Tape size="l">{t.title}</Tape>
      <p>{t.text}</p>
      <Key ctl={`view.${id}.rack`} label="Back to Rack" onClick={onRack} />
    </section>
  );
}
