// The Drum Kit face's media (IF): each pad's sample name and waveform, read from the song and the page's sample cache
// (samples.ts measures peaks once per asset). The face never sees assets; it gets names and a signed trace.
import type { DrumKitMedia } from "@creation-studio/plugin-ui/instruments/drumkit";
import { padsOf } from "../../pages/Synth/drumkit.ts";
import { ensureSample, useSamples } from "../../pages/Synth/samples.ts";
import { synthStore } from "../../pages/Synth/store.ts";

/** Peaks are magnitudes; the face draws a signed trace, so each peak is given as a pair (+p, -p). */
const signed = (peaks: readonly number[]) => peaks.flatMap((p) => [p, -p]);

const made = new Map<string, DrumKitMedia>();

/** One media object per channel, so the face's effects do not restart on every render (DK4 review 3). */
export function drumkitMedia(channelId: string): DrumKitMedia {
  const known = made.get(channelId);
  if (known) return known;
  const media = makeMedia(channelId);
  made.set(channelId, media);
  return media;
}

function makeMedia(channelId: string): DrumKitMedia {
  const read = () => {
    const pads = padsOf(synthStore.getState().song, channelId);
    const info = useSamples.getState().info;
    return Array.from({ length: 8 }, (_, i) => {
      const p = pads[i];
      if (!p) return {};
      void ensureSample(p.asset.id);
      const peaks = info[p.asset.id]?.peaks;
      return { ...(p.name ? { name: p.name } : {}), ...(peaks ? { waveform: signed(peaks) } : {}) };
    });
  };
  return {
    pads: read,
    subscribe(fn) {
      const a = synthStore.subscribe((s, prev) => { if (s.song !== prev.song) fn(); });
      const b = useSamples.subscribe(fn);
      return () => { a(); b(); };
    },
  };
}
