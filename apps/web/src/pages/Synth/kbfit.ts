// INV-036: the kick and bass fit lamp's logic. Offline, the server renders one bar of the saved song's kick and bass and measures it
// (`POST /api/songs/:id/fit`); while the song plays, the analysis feed of the two strips refreshes it (the feed carries a spectrum per
// strip, so the live reading is the 30 to 120 Hz power of each, about every 21 ms). The measuring maths is `packages/synth/src/fit.ts`.
import { LiveFit, feedHopMs, fitChannels, fitFixes, fitLabel, fitSentence, type Fit, type FitVerdict } from "@creation-studio/synth";
import { useEffect, useState } from "react";
import { useAudio, watchChannelSpectrum } from "./audio.ts";
import { useSynth } from "./store.ts";

export type FitSource = "offline" | "live";
export type FitReading = { fit: Fit; source: FitSource };

/** What the lamp shows for a reading: a short label, the tone, the explaining sentence, the fixes (text only). Pure. */
export type Lamp = { verdict: FitVerdict; label: string; sentence: string; fixes: string[]; /** Where the numbers come from, in words. */ basis: string };

export function lampOf(reading: FitReading | undefined): Lamp {
  if (reading === undefined) return { verdict: "unknown", label: "Fit …", sentence: "Measuring how the bass sits under the kick's tail.", fixes: [], basis: "" };
  const { fit, source } = reading;
  return {
    verdict: fit.verdict,
    label: fitLabel(fit),
    sentence: fitSentence(fit),
    fixes: fitFixes(fit),
    basis: source === "live" ? "Measured live from what is playing." : "Measured from one rendered bar of the saved song.",
  };
}

/** The whole text of the hover or focus note. */
export const lampText = (l: Lamp): string => [l.sentence, ...(l.fixes.length ? [`Usual fixes: ${l.fixes.join(" ")}`] : []), ...(l.basis ? [l.basis] : [])].join(" ");

/** The fit of a saved song from the server; undefined when there is none to give (no pair, offline, an error). */
export async function fetchFit(songId: string, fetchImpl: typeof fetch = (i, o) => globalThis.fetch(i, o)): Promise<Fit | undefined> {
  try {
    const res = await fetchImpl(`/api/songs/${encodeURIComponent(songId)}/fit`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    if (!res.ok) return undefined;
    const body = (await res.json()) as { fit?: Fit };
    return body.fit;
  } catch { return undefined; }
}

/** Does this channel get a lamp: it is the song's bass track and the song has a kick track. */
export const hasFit = (song: Parameters<typeof fitChannels>[0], channelId: string): boolean => { const c = fitChannels(song); return c.bass === channelId && c.kick !== undefined; };

/**
 * The reading for a bass channel. Offline from the server whenever the saved revision changes (after a short wait, so a burst of edits is one
 * request); live while the song plays and the feed has a kick hit to read, falling back to the offline reading when it has not.
 */
export function useKickBassFit(channelId: string): FitReading | undefined {
  const enabled = useSynth((s) => hasFit(s.song, channelId));
  const songId = useSynth((s) => s.song.id);
  const saved = useSynth((s) => s.savedRevision);
  const kickId = useSynth((s) => fitChannels(s.song).kick);
  const playing = useAudio((s) => s.playing);
  const sampleRate = useAudio((s) => s.sampleRate) ?? 48000;
  const [offline, setOffline] = useState<Fit | undefined>(undefined);
  const [live, setLive] = useState<Fit | undefined>(undefined);

  useEffect(() => {
    if (!enabled || saved === null || saved === undefined) return;
    let current = true;
    const timer = setTimeout(() => { void fetchFit(songId).then((f) => { if (current && f !== undefined) setOffline(f); }); }, 400);
    return () => { current = false; clearTimeout(timer); };
  }, [enabled, songId, saved]);

  useEffect(() => {
    if (!enabled || !playing || kickId === undefined) { setLive(undefined); return; }
    const kick = watchChannelSpectrum(kickId), bass = watchChannelSpectrum(channelId);
    if (kick === undefined || bass === undefined) { kick?.stop(); bass?.stop(); return; }
    const hop = feedHopMs(sampleRate), window = new LiveFit(hop);
    let shown = "";
    const read = setInterval(() => { const k = kick.read(), b = bass.read(); if (k !== undefined && b !== undefined) window.push(k, b); }, hop);
    const show = setInterval(() => {
      const f = window.fit();
      // Only a settled reading replaces the offline one; the key keeps the lamp from re-rendering on every pass.
      const key = f.verdict === "unknown" ? "" : `${f.verdict}|${Math.round(f.tailMs / 10)}|${Math.round((f.bassStartMs ?? -1) / 10)}`;
      if (key !== shown) { shown = key; setLive(key === "" ? undefined : f); }
    }, 250);
    return () => { clearInterval(read); clearInterval(show); kick.stop(); bass.stop(); setLive(undefined); };
  }, [enabled, playing, kickId, channelId, sampleRate]);

  if (!enabled) return undefined;
  if (live !== undefined) return { fit: live, source: "live" };
  return offline === undefined ? undefined : { fit: offline, source: "offline" };
}
