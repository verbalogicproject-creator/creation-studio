// The Drum Kit face's media (IF): each pad's sample name and waveform, read from the song and the page's sample cache
// (samples.ts measures peaks once per asset). The face never sees assets; it gets names and a signed trace.
import type { DrumKitMedia } from "@creation-studio/plugin-ui/instruments/drumkit";
import { padsOf } from "../../pages/Synth/drumkit.ts";
import { ensureSample, useSamples } from "../../pages/Synth/samples.ts";
import { uploadSample } from "../../pages/Synth/samplesApi.ts";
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
    // The face's Sample button: pick an audio file, upload it as a pad sample, and hand back the pad-sample payload.
    // The face counts pads from 0 here; the action counts them 1 to 8. Cancelling the chooser makes no action.
    samplePayload: (pad) => pickAudioFile().then(async (file) => {
      if (!file) return undefined;
      const made = await uploadSample(file, file.name);
      return { pad: pad + 1, asset: made.ref, name: file.name.replace(/\.[^.]+$/, "").slice(0, 40) };
    }),
  };
}

/** A one-shot file chooser; resolves undefined when the person cancels. */
function pickAudioFile(): Promise<File | undefined> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "audio/*";
    input.addEventListener("change", () => resolve(input.files?.[0] ?? undefined), { once: true });
    input.addEventListener("cancel", () => resolve(undefined), { once: true });
    input.click();
  });
}
