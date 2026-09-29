// The Rack's budget line: an estimate of the CPU the song needs, as the sum over the instrument
// channels of (voices in use × the module's measured cost per voice). The cost per voice is the
// number in the module's descriptor.json (task A2's benchmark, % of one core). A channel's voices in
// use are the most notes its patterns ever hold at once, capped at the module's voice count. The song's
// effects (inserts on channels, buses and the master, sends' returns) add one instance each at the cost
// per instance in the descriptor; a bypassed insert is compiled away and adds nothing.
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

/** One effect instance in the song (an insert on a channel, a bus or the master), costed once: the descriptor's cost per instance. */
export type InsertCost = {
  /** Channel or bus name, or "Master". */
  owner: string;
  node: string;
  moduleId: string;
  /** % of one core for one instance; undefined when the descriptor has no number (or has not loaded). */
  percent: number | undefined;
};

export type Budget = {
  channels: ChannelCost[];
  /** The effects in use: bypassed inserts are compiled away and cost nothing, so they are left out. */
  inserts: InsertCost[];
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
  const inserts: InsertCost[] = [];
  const addInserts = (owner: string, patch: Song["master"]["inserts"]) => {
    for (const n of patch.nodes) if (!n.bypass) inserts.push({ owner, node: n.id, moduleId: n.module.id, percent: facts[n.module.id]?.cpuPerInstance });
  };
  for (const c of song.channels) addInserts(c.name, c.inserts);
  for (const b of song.buses) addInserts(b.name, b.inserts);
  addInserts("Master", song.master.inserts);
  const missing = [...channels.filter((c) => c.percent === undefined).map((c) => c.name), ...inserts.filter((i) => i.percent === undefined).map((i) => `${i.owner} ${i.moduleId}`)];
  return {
    channels,
    inserts,
    total: missing.length > 0 ? undefined : channels.reduce((sum, c) => sum + (c.percent ?? 0), 0) + inserts.reduce((sum, i) => sum + (i.percent ?? 0), 0),
    voices: channels.reduce((sum, c) => sum + c.voices, 0),
    missing,
  };
}

/** "3.1 %", or an em dash when the estimate is incomplete. */
export const formatPercent = (p: number | undefined) => (p === undefined || !Number.isFinite(p) ? "—" : `${p < 10 ? p.toFixed(1) : Math.round(p)} %`);

/** The words beside the number: "3 voices in use", and which channels have no measured cost. */
export function budgetDetail(b: Budget): string {
  const voices = `${b.voices} ${b.voices === 1 ? "voice" : "voices"} in use${b.inserts.length > 0 ? ` · ${b.inserts.length} ${b.inserts.length === 1 ? "effect" : "effects"}` : ""}`;
  return b.missing.length > 0 ? `${voices} · cost not measured for ${b.missing.join(", ")}` : voices;
}

/** The whole line as one sentence: "3.1 % of one core · 3 voices in use", or "— · 3 voices in use · cost not measured for Kick". */
export const budgetText = (b: Budget): string => `${b.total === undefined ? "—" : `${formatPercent(b.total)} of one core`} · ${budgetDetail(b)}`;

/** How full the meter is, 0..1 (a whole core is full). Zero when unknown. */
export const budgetFill = (b: Budget) => (b.total === undefined ? 0 : Math.min(1, Math.max(0, b.total / 100)));

/** Every module id the song uses (instruments and effects): the descriptors to read for the estimate. */
export function moduleIdsOf(song: Song): string[] {
  const ids = new Set<string>();
  for (const c of song.channels) for (const n of [...(c.instrument?.nodes ?? []), ...c.inserts.nodes]) ids.add(n.module.id);
  for (const b of song.buses) for (const n of b.inserts.nodes) ids.add(n.module.id);
  for (const n of song.master.inserts.nodes) ids.add(n.module.id);
  return [...ids].sort();
}
