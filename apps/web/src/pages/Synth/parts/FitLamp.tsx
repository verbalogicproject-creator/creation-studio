// The kick and bass fit lamp (INV-036) on the bass track's strip: a lamp shape, the verdict as a word, and on hover or focus the numbers in
// words with the usual fixes as text. The colour is never the only signal: each verdict has its own shape and its own word.
import { hasFit, lampOf, lampText, useKickBassFit, type FitReading } from "../kbfit.ts";
import { useSynth } from "../store.ts";

/** The lamp for a reading (pure; the states render without an engine). */
export function FitLampView({ reading, ctl = "fit.lamp" }: { reading: FitReading | undefined; ctl?: string }) {
  const lamp = lampOf(reading), text = lampText(lamp);
  return (
    <span className={`cs-fit cs-fit--${lamp.verdict}`} data-ctl={ctl} data-verdict={lamp.verdict} data-source={reading?.source} role="status" tabIndex={0} aria-label={`Kick and bass fit: ${lamp.label}. ${text}`}>
      <i className="cs-fit__lamp" aria-hidden="true" />
      <span className="cs-fit__label">{lamp.label}</span>
      <span className="cs-fit__tip" role="tooltip">{text}</span>
    </span>
  );
}

/** The lamp of one channel: nothing unless it is the song's bass track and the song has a kick track. */
export function FitLamp({ channelId, ctl }: { channelId: string; ctl?: string }) {
  const on = useSynth((s) => hasFit(s.song, channelId));
  if (!on) return null;
  return <FitLampLive channelId={channelId} ctl={ctl} />;
}

function FitLampLive({ channelId, ctl }: { channelId: string; ctl?: string }) {
  return <FitLampView reading={useKickBassFit(channelId)} ctl={ctl} />;
}
