import { useEffect } from "react";
import { selectionCss, useSelectedChannel } from "./followSelection.ts";

/**
 * The selected channel's rack row and mixer strip are marked and scrolled into view (rule R3). A style rule keyed by the
 * channel id marks them where they are drawn, so the rack and the mixer need no wiring; the elements are found by the
 * attributes the rack and the mixer already carry.
 */
export function SelectionMarks({ root }: { root: { current: HTMLElement | null } }) {
  const channel = useSelectedChannel();
  useEffect(() => {
    if (channel === undefined || !root.current) return;
    const id = channel.replace(/["\\]/g, "\\$&");
    for (const selector of [`[data-ctl="channel.${id}"]`, `[data-strip="channel:${id}"]`]) root.current.querySelector(selector)?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [channel, root]);
  return channel === undefined ? null : <style data-selection-marks={channel}>{selectionCss(channel)}</style>;
}
