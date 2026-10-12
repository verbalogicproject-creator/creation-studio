import { registerBody, type WindowBodyProps } from "../bodies.ts";
import { synthStore, useSynth } from "../../pages/Synth/store.ts";
import { RoutingContent } from "../routing/RoutingContent.tsx";

export function RoutingWindow({ window }: WindowBodyProps) {
  useSynth((s) => s.song.revision);
  const id = useSynth((s) => s.song.id);
  return <RoutingContent key={`${window.id}/${id}`} song={synthStore.getState().song} />;
}

registerBody("routing", RoutingWindow);
