import { cableSourceChoices } from "../panels/model.ts";
import { sourceAnchor } from "../cables/anchors.ts";
import { addressKey, ownerKey, allNodes, type Song } from "@creation-studio/synth";
import type { SagSurface } from "./surface.ts";
import { sagIds } from "./ids.ts";

export type SagMatch = { id: string; name: string; words: string[]; score: number; window?: string; module?: string };
const tokens = (words: string): string[] => words.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
/** Requires every word to match; ties stay explicit rather than selecting a guessed knob. */
function rankControls(surface: SagSurface, song: Song, query: string, extra: readonly Omit<SagMatch, "score">[] = []): SagMatch[] {
  const candidates: Omit<SagMatch, "score">[] = [...surface.commands.map((c) => ({ id: c.id, name: c.name, words: c.words })), ...extra];
  for (const w of surface.windows) candidates.push({ id: w.id, name: w.name, words: [w.name, w.type], window: w.id });
  for (const { address, node } of allNodes(song)) {
    const module = surface.modules.find((m) => m.id === node.module.id);
    if (!module) continue;
    const who = address.owner;
    const owner = who.kind === "master" ? "Master" : (who.kind === "channel" ? song.channels : song.buses).find((c) => c.id === who.id)?.name ?? who.id;
    for (const p of module.parameters) candidates.push({ id: sagIds.parameter(addressKey(address), p.name), name: `${owner} ${module.name} ${p.label}`, words: [owner, module.id, ...p.words], window: sagIds.window("plugin", addressKey(address)), module: module.id });
  }
  const owners = [...song.channels.map((c) => ({ owner: { kind: "channel" as const, id: c.id }, name: c.name, sends: c.sends })), ...song.buses.map((b) => ({ owner: { kind: "bus" as const, id: b.id }, name: b.name, sends: b.sends })), { owner: { kind: "master" as const }, name: "Master", sends: [] }];
  for (const strip of owners) {
    for (const [param, label] of [["volDb", "volume fader level gain"], ["pan", "pan balance"], ["mute", "mute"], ...(strip.owner.kind === "channel" ? [["solo", "solo"]] : [])]) candidates.push({ id: sagIds.strip(ownerKey(strip.owner), param!), name: `${strip.name} ${param === "volDb" ? "volume" : param}`, words: [strip.name, label!], window: sagIds.window("mixer") });
    for (const send of strip.sends) {
      const bus = song.buses.find((b) => b.id === send.bus)?.name ?? send.bus;
      candidates.push({ id: sagIds.strip(ownerKey(strip.owner), `sendLevel/${send.bus}`), name: `${strip.name} send to ${bus}`, words: [strip.name, bus, "send level volume"], window: sagIds.window("mixer") });
    }
  }
  for (const choice of cableSourceChoices(song)) candidates.push({ id: sagIds.source(sourceAnchor(choice.source)), name: choice.label.replace(/\u00b7/g, ","), words: [choice.label, "source", choice.source.kind], window: sagIds.window("cables") });
  const needle = query.trim(), terms = tokens(needle);
  if (!terms.length) return [];
  const channelWords = new Set(["level", "volume", "fader", "pan", "mute", "solo"]);
  const namedStrips = owners.filter((strip) => tokens(strip.name).every((word) => terms.includes(word)));
  const mixerIntent = terms.some((term) => channelWords.has(term));
  const byId = new Map<string, Omit<SagMatch, "score">>();
  for (const candidate of candidates) { const old = byId.get(candidate.id); byId.set(candidate.id, old ? { ...old, words: [...new Set([...old.words, ...candidate.words])] } : candidate); }
  const unique = [...byId.values()];
  return unique.map((c) => {
    const words = tokens(c.words.join(" "));
    const exact = c.id === needle;
    const matched = terms.every((t) => words.some((w) => w === t || w.startsWith(t)));
    const stripIntent = mixerIntent && namedStrips.some((strip) => {
      const prefix = sagIds.strip(ownerKey(strip.owner), "");
      return c.id.startsWith(prefix) && !c.id.slice(prefix.length).startsWith("sendLevel/") && terms.every((t) => tokens(strip.name).includes(t) || channelWords.has(t));
    });
    return { ...c, score: exact ? 10000 : !matched ? 0 : terms.reduce((n, t) => n + (words.includes(t) ? 100 : 30), 0) + (stripIntent ? 1000 : 0) + (tokens(c.name).join(" ") === terms.join(" ") ? 50 : 0) };
  }).filter((c) => c.score > 0).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}

/** Id ordering is presentation only; equal best scores require a choice. */
function matchResult(matches: SagMatch[]) {
  const candidates = matches.filter((match) => match.score === matches[0]?.score);
  return { ambiguous: candidates.length > 1, candidates, matches };
}

export function findControls(surface: SagSurface, song: Song, query: string, extra: readonly Omit<SagMatch, "score">[] = []) {
  return matchResult(rankControls(surface, song, query, extra));
}
