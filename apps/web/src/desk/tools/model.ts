import type { Song } from "@creation-studio/synth";
import { headNode } from "../../pages/Synth/params.ts";
import { agentStatus } from "../../pages/Synth/parts/DevPanel.tsx";

export function toolChannels(song: Song, pads = false) {
  return song.channels.filter((channel) => {
    const head = headNode(channel);
    return pads ? head?.module.id === "drumkit" : head !== undefined;
  });
}

export function toolChannel(song: Song, selected: string | undefined, pads = false) {
  const channels = toolChannels(song, pads);
  return channels.find((channel) => channel.id === selected) ?? channels[0];
}

type Bridge = Parameters<typeof agentStatus>[0];
export function devLamps(engine: { state: string; underruns: number; lost: number; audio: string }, bridge: Bridge) {
  const engineTone = engine.audio === "error" ? "error" : engine.lost > 0 ? "warning" : engine.audio === "starting" ? "warning" : engine.audio === "ready" ? "on" : "off";
  const agentTone = bridge.enabled ? (bridge.connected ? "on" : "warning") : "off";
  return {
    engine: { tone: engineTone, label: `Engine ${engine.audio}, ${engine.state}, ${engine.underruns} underruns, ${engine.lost} new` },
    agent: { tone: agentTone, label: `Agent bridge: ${agentStatus(bridge)}` },
  };
}
