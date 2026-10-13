// The studio's host for the Chain Canvas face (lane CC-F): it joins the face to the song. The canvas's data and parameters
// are read from the node the bridge is bound to; every edit is a command envelope through the store (one undo step); an inner
// effect opens in its own Plugin window, addressed through the canvas (`channel:lead/inserts/cc1:eq`).
import { useMemo } from "react";
import { nodeAt, parseAddressKey } from "@creation-studio/synth";
import { ChainCanvasFace, type AnalysisFeed, type CanvasHost, type FaceProps } from "@creation-studio/plugin-ui";
import { tapIndex, readCanvas } from "@creation-studio/plugin-ui/chaincanvas";
import { useSynth, synthStore } from "../../pages/Synth/store.ts";
import { MODULE_CATALOG, specOf } from "../catalog.ts";
import { openPlugin } from "../workspace.ts";

export function CanvasFace(props: FaceProps) {
  const { bridge } = props;
  const song = useSynth((s) => s.song);
  const address = useMemo(() => parseAddressKey(bridge.address), [bridge.address]);
  const node = address ? nodeAt(song, address) : undefined;
  const host = useMemo<CanvasHost | undefined>(() => {
    if (!address || !node) return undefined;
    const ref = { owner: address.owner, patch: address.patch, canvas: address.node };
    const raw = node.state.data as Record<string, unknown>;
    const tapable = bridge.spec.params.some((p) => p.name === "tap") && bridge.analysis !== undefined;
    return {
      ref, module: node.module, data: raw, params: node.state.params, catalog: MODULE_CATALOG, specOf,
      edit: (label, commands) => synthStore.getState().edit(label, commands),
      openNode: (inner) => openPlugin({ owner: address.owner, patch: address.patch, canvas: address.node, node: inner }),
      ...(tapable ? { tap: (edge: string): AnalysisFeed | undefined => {
        // The tap is a preview, never a song edit: a gesture on the hidden `tap` parameter, cancelled when the feed stops.
        const gesture = bridge.begin(["tap"]);
        gesture.set("tap", tapIndex(readCanvas(raw), edge));
        const feed = bridge.analysis!.watch();
        if (!feed) { gesture.cancel(); return undefined; }
        return { get closed() { return feed.closed === true; }, read: () => feed.read(), stop: () => { feed.stop(); gesture.cancel(); } };
      } } : {}),
    };
  }, [address, node, bridge]);
  return <ChainCanvasFace {...props} {...(host ? { canvas: host } : {})} />;
}
