// The Rack's budget line: an estimate of the CPU the song needs, as the sum over the instrument
// channels of (voices in use × the module's measured cost per voice). The cost per voice is the
// number in the module's descriptor.json (task A2's benchmark, % of one core). A channel's voices in
// use are the most notes its patterns ever hold at once, capped at the module's voice count.
//
// It is an estimate: it does not know the effects, the mixer or the master. A missing number stays
// missing ("—"); nothing is filled in. Frozen tracks do not exist yet, so nothing is left out for them.
import type { Song } from "@creation-studio/synth";
import type { ModuleFacts } from "./modules.ts";
import { headNode } from "./params.ts";

/** The most notes of one channel sounding together in any one pattern the playlist uses (a note runs from its start for its duration). */
export function peakVoices(song: Song, channelId: string): number {
  const used = new Set<string>();
  for (const lane of song.lanes) for (const block of lane.blocks) if (!block.muted) used.add(block.pattern);
  let peak = 0;
  for (const pattern of song.patterns) {
    if (pattern.kind !== "midi" || !used.has(pattern.id)) continue;
    const events: [number, number][] = [];
    for (const n of pattern.notes[channelId] ?? []) events.push([n.start, 1], [n.start + n.duration, -1]);
    // At the same time a note that ends frees its voice before one that starts takes it.
    events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let now = 0;
    for (const [, d] of events) {
      now += d;
      if (now > peak) peak = now;
    }
  }
  return peak;
}

export type ChannelCost = {
  channelId: string;
  name: string;
  moduleId: string;
  /** Voices in use: the peak, capped at the module's voice count when it says. */
  voices: number;
  /** % of one core per voice, from the descriptor; undefined when it has none (or has not loaded). */
  perVoice: number | undefined;
  /** voices × perVoice; undefined when the per-voice number is missing and there are voices. */
  percent: number | undefined;
};

export type Budget = {
  channels: ChannelCost[];
  /** The sum, % of one core; undefined when any channel that has voices lacks its number. */
  total: number | undefined;
  /** Voices in use, over all instrument channels. */
  voices: number;
  /** Names of the channels whose cost is unknown. */
  missing: string[];
};

/** The estimate for a song, given each module's facts by id (undefined while a descriptor is loading). */
export function estimateBudget(song: Song, facts: Record<string, ModuleFacts | undefined>): Budget {
  const channels: ChannelCost[] = [];
  for (const c of song.channels) {
    const head = headNode(c);
    if (c.kind !== "instrument" || head === undefined) continue;
    const moduleId = head.module.id;
    const f = facts[moduleId];
    const peak = peakVoices(song, c.id);
    const voices = f?.voices === undefined ? peak : Math.min(peak, f.voices);
    const perVoice = f?.cpuPerVoice;
    channels.push({ channelId: c.id, name: c.name, moduleId, voices, perVoice, percent: voices === 0 ? 0 : perVoice === undefined ? undefined : voices * perVoice });
  }
  const missing = channels.filter((c) => c.percent === undefined).map((c) => c.name);
  return {
    channels,
    total: missing.length > 0 ? undefined : channels.reduce((sum, c) => sum + (c.percent ?? 0), 0),
    voices: channels.reduce((sum, c) => sum + c.voices, 0),
    missing,
  };
}

/** "3.1 %", or an em dash when the estimate is incomplete. */
export const formatPercent = (p: number | undefined) => (p === undefined || !Number.isFinite(p) ? "—" : `${p < 10 ? p.toFixed(1) : Math.round(p)} %`);

/** The words beside the number: "3 voices in use", and which channels have no measured cost. */
export function budgetDetail(b: Budget): string {
  const voices = `${b.voices} ${b.voices === 1 ? "voice" : "voices"} in use`;
  return b.missing.length > 0 ? `${voices} · cost not measured for ${b.missing.join(", ")}` : voices;
}

/** The whole line as one sentence: "3.1 % of one core · 3 voices in use", or "— · 3 voices in use · cost not measured for Kick". */
export const budgetText = (b: Budget): string => `${b.total === undefined ? "—" : `${formatPercent(b.total)} of one core`} · ${budgetDetail(b)}`;

/** How full the meter is, 0..1 (a whole core is full). Zero when unknown. */
export const budgetFill = (b: Budget) => (b.total === undefined ? 0 : Math.min(1, Math.max(0, b.total / 100)));
