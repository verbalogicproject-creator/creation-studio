// The Sample Synth's sample: its name and licence, its root note (the key that plays it at its own pitch) and "Detect root", which listens to the
// decoded sample (rootOf, the same tracker Sing uses) and writes the root it finds, with how sure it is, in ONE command. A sound with no pitch
// (noise, a hit) is still given a root, and the block says it is a guess.
import { decodeWav, rootOf } from "@creation-studio/synth";
import { useState } from "react";
import { Key } from "../controls/Key.tsx";
import { ForgeSheet } from "./ForgeView.tsx";
import { Tape } from "../controls/Tape.tsx";
import { headNode } from "../params.ts";
import { resolveSampleBytes, useMissingSamples } from "../samples.ts";
import { retryMissingSamples } from "../audio.ts";
import { rootCommand, midiName, type RootFound } from "../sounds.ts";
import { synthStore, useSynth } from "../store.ts";

type Data = { sample?: { id: string; licence?: string }; root?: number; rootConfidence?: number; pitched?: boolean; source?: { asset?: { id: string } } };

/** The words under the root: how sure the last detection was. */
export function rootNote(d: Data): string {
  if (d.rootConfidence === undefined) return "Set by hand, or press Detect root.";
  return d.pitched === false ? `A guess (${Math.round(d.rootConfidence * 100)} % sure): this sound has no clear pitch.` : `Detected, ${Math.round(d.rootConfidence * 100)} % sure.`;
}

/** The plain line for a sample the engine could not load, with Retry. */
export function SampleLost({ channelId, onRetry }: { channelId: string; onRetry: () => void }) {
  return (
    <div className="cs-banner cs-banner--error" role="alert" data-ctl={`panel.${channelId}.sample.lost`}>
      This sample could not be loaded, so the track is silent.
      <div className="cs-banner__actions">
        <Key ctl={`panel.${channelId}.sample.retry`} label="Retry" ariaLabel="Ask for the sample again (restarts the sound engine)" onClick={onRetry} />
      </div>
    </div>
  );
}

export function SampleBlock({ channelId }: { channelId: string }) {
  const data = useSynth((s) => {
    const c = s.song.channels.find((x) => x.id === channelId);
    return c === undefined ? undefined : (headNode(c)?.state.data as Data | undefined);
  });
  const [status, setStatus] = useState<string | undefined>(undefined);
  const [forging, setForging] = useState(false);
  const sample = data?.sample;
  const missing = useMissingSamples();
  const lost = sample !== undefined && missing.includes(sample.id);
  const detect = async () => {
    if (sample === undefined) return;
    setStatus("Listening…");
    const bytes = await resolveSampleBytes(sample.id);
    if (bytes === undefined) return setStatus("That sample could not be read, so its root cannot be found.");
    try {
      const d = decodeWav(bytes);
      const mono = new Float32Array(d.channels[0]?.length ?? 0);
      for (const ch of d.channels) for (let i = 0; i < mono.length; i++) mono[i]! += (ch[i] ?? 0) / d.channels.length;
      const r = rootOf(mono, d.rate);
      const found: RootFound = { midi: r.midi, confidence: r.confidence, pitched: r.pitched };
      const cmd = rootCommand(synthStore.getState().song, channelId, found);
      if (cmd !== undefined) synthStore.getState().edit(`Detect root ${midiName(found.midi)}`, [cmd]);
      setStatus(undefined);
    } catch (e) {
      setStatus(`That sample could not be analysed (${e instanceof Error ? e.message : String(e)}).`);
    }
  };
  return (
    <section className="cs-plate cs-pl cs-pl--wide" data-ctl={`panel.${channelId}.sample`} aria-label="Sample">
      <header className="cs-pl__head">
        <Tape size="s">Sample</Tape>
      </header>
      {sample === undefined ? (
        <p className="cs-fx__none" data-ctl={`panel.${channelId}.sample.none`}>
          No sample yet. Load a Sound from the chip above: it brings its sample.
        </p>
      ) : (
        <div className="cs-fx__sec">
          <div className="cs-conn__head">
            <Tape size="s" ctl={`panel.${channelId}.sample.name`}>
              {sample.id.replace(/^kit:[^/]+\//, "")}
            </Tape>
            {sample.licence !== undefined && <span className="cs-chip">{sample.licence}</span>}
          </div>
          <div className="cs-conn__mode">
            <span className="cs-knob__name">Root</span>
            <Tape size="s" ctl={`panel.${channelId}.sample.root`}>
              {midiName(data?.root ?? 60)}
            </Tape>
            <Key ctl={`panel.${channelId}.sample.forge`} variant="ghost" label="Forge…" ariaLabel="Open the Forge on this sample's take" onClick={() => setForging(true)} />
            <Key ctl={`panel.${channelId}.sample.detect`} label="Detect root" ariaLabel="Detect the root note of the sample" onClick={() => void detect()} />
          </div>
          {lost && <SampleLost channelId={channelId} onRetry={() => void retryMissingSamples()} />}
          <p className="cs-conn__note" data-ctl={`panel.${channelId}.sample.confidence`}>
            {rootNote(data ?? {})}
          </p>
          {status !== undefined && (
            <p className="cs-conn__note" role="status" data-ctl={`panel.${channelId}.sample.status`}>
              {status}
            </p>
          )}
        </div>
      )}
      {forging && sample !== undefined && <ForgeSheet open onClose={() => setForging(false)} channelId={channelId} source={{ id: data?.source?.asset?.id ?? sample.id, title: sample.id.replace(/^kit:[^/]+\//, "") }} />}
    </section>
  );
}
