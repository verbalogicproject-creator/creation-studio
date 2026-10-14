import { useSynth } from "../pages/Synth/store.ts";
import { selectedChannelName, useSelectedChannel } from "./followSelection.ts";

/** The track a window follows (the selection bus, rule R3), shown in the window's header as "this track". */
export function ThisTrack({ note }: { note?: string }) {
  const channel = useSelectedChannel();
  const name = useSynth((s) => selectedChannelName(s.song, channel));
  return <p className="desk-this-track" role="status" data-this-track={name === undefined ? undefined : channel}>
    {name === undefined ? "This track: none selected. Click a track to follow it." : `This track: ${name}.`}{note ? ` ${note}` : ""}
  </p>;
}
