// The view navigation: a 60 px bar at the bottom on a portrait phone, a 60 px rail on the left in
// phone landscape, tabs along the top on a desktop (the CSS picks; this is one component). Sing is
// not a view: it opens its own flow and returns to the view you were in.
import { useEffect, useRef, type ReactNode } from "react";
import { IconDrums, IconFx, IconMic, IconMixer, IconMod, IconPatch, IconPlaylist, IconRack, IconRoll } from "../controls/icons.tsx";
import { Tape } from "../controls/Tape.tsx";
import { WireKey } from "./Wire.tsx";

export const VIEWS: readonly { id: "rack" | "playlist" | "mixer" | "roll" | "drums" | "patch" | "mod" | "fx"; label: string; icon: ReactNode }[] = [
  { id: "rack", label: "Rack", icon: <IconRack /> },
  { id: "playlist", label: "Playlist", icon: <IconPlaylist /> },
  { id: "mixer", label: "Mixer", icon: <IconMixer /> },
  { id: "fx", label: "FX", icon: <IconFx /> },
  { id: "roll", label: "Roll", icon: <IconRoll /> },
  { id: "drums", label: "Drums", icon: <IconDrums /> },
  { id: "patch", label: "Patch", icon: <IconPatch /> },
  { id: "mod", label: "Macros", icon: <IconMod /> },
];
export type ViewId = (typeof VIEWS)[number]["id"];

/**
 * On a 360 px phone eight entries of 44 px do not fit beside a 62 px Sing key, so the seven views scroll sideways INSIDE the nav (the nav itself never
 * makes the page scroll) with a shadow at the edge that still has more behind it, the current view is scrolled into sight, and Sing stays pinned
 * outside the scroller, always visible. Every key stays 44 px or more. In the landscape rail and on a desktop the views lay out as before.
 */
export function ViewNav({ view, onView, onSing }: { view: ViewId; onView: (id: ViewId) => void; onSing: () => void }) {
  const on = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    on.current?.scrollIntoView?.({ inline: "nearest", block: "nearest" });
  }, [view]);
  return (
    <nav className="cs-nav" aria-label="Synth views">
      <div className="cs-nav__views" data-ctl="nav.views" role="group" aria-label="Views">
        {VIEWS.map((v) => (
          <button key={v.id} ref={view === v.id ? on : undefined} type="button" className={`cs-nv${view === v.id ? " is-on" : ""}`} data-ctl={`nav.${v.id}`} aria-current={view === v.id ? "page" : undefined} onClick={() => onView(v.id)}>
            {v.icon}
            <span>{v.label}</span>
          </button>
        ))}
      </div>
      <button type="button" className="cs-nv cs-nv--sing" data-ctl="nav.sing" aria-label="Sing an idea" onClick={onSing}>
        <IconMic />
        <Tape size="s">Sing</Tape>
      </button>
      <WireKey />
    </nav>
  );
}
