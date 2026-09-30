// The view navigation: a 60 px bar at the bottom on a portrait phone, a 60 px rail on the left in
// phone landscape, tabs along the top on a desktop (the CSS picks; this is one component). Sing is
// not a view: it opens its own flow and returns to the view you were in.
import type { ReactNode } from "react";
import { IconDrums, IconMic, IconMixer, IconMod, IconPatch, IconPlaylist, IconRack, IconRoll } from "../controls/icons.tsx";
import { Tape } from "../controls/Tape.tsx";

export const VIEWS: readonly { id: "rack" | "playlist" | "mixer" | "roll" | "drums" | "patch" | "mod"; label: string; icon: ReactNode }[] = [
  { id: "rack", label: "Rack", icon: <IconRack /> },
  { id: "playlist", label: "Playlist", icon: <IconPlaylist /> },
  { id: "mixer", label: "Mixer", icon: <IconMixer /> },
  { id: "roll", label: "Roll", icon: <IconRoll /> },
  { id: "drums", label: "Drums", icon: <IconDrums /> },
  { id: "patch", label: "Patch", icon: <IconPatch /> },
  { id: "mod", label: "Macros", icon: <IconMod /> },
];
export type ViewId = (typeof VIEWS)[number]["id"];

export function ViewNav({ view, onView, onSing }: { view: ViewId; onView: (id: ViewId) => void; onSing: () => void }) {
  return (
    <nav className="cs-nav" aria-label="Synth views">
      {VIEWS.map((v) => (
        <button key={v.id} type="button" className={`cs-nv${view === v.id ? " is-on" : ""}`} data-ctl={`nav.${v.id}`} aria-current={view === v.id ? "page" : undefined} onClick={() => onView(v.id)}>
          {v.icon}
          <span>{v.label}</span>
        </button>
      ))}
      <button type="button" className="cs-nv cs-nv--sing" data-ctl="nav.sing" aria-label="Sing an idea" onClick={onSing}>
        <IconMic />
        <Tape size="s">Sing</Tape>
      </button>
    </nav>
  );
}
