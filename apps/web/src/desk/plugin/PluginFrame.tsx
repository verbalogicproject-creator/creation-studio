import { bindSagBridge } from "../sag/bindings.ts";
import { sagIds } from "../sag/ids.ts";
// The PluginFrame (DK3 Faces lane, workspace-spec §2): the body of a Plugin window (one insert node) and of an Instrument
// window (one channel's instrument). It resolves the node, owns its ParamBridge (pluginbridge.ts) for the face, and gives
// the frame's own controls: bypass for an insert, and the face scale. Modules get their kit face (AutoFace, or a custom
// glass once registered); the five custom-glass modules and the Sample Synth (whose sample actions the bridge does not take
// yet) show the editor the phone has for them until their face lands.
import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";
import { addressKey, allNodes, nodeAt, PLUGIN_SCALES, type NodeAddress, type Song, type WindowState } from "@creation-studio/synth";
import { useSynth, synthStore } from "../../pages/Synth/store.ts";
import { headNode, moduleLabel } from "../../pages/Synth/params.ts";
import { studioBridge } from "../../pages/Synth/pluginbridge.ts";
import { ProEqEditor } from "../../pages/Synth/parts/ProEqEditor.tsx";
import { ProFilterEditor } from "../../pages/Synth/parts/ProFilterEditor.tsx";
import { InstrumentPanel } from "../../pages/Synth/parts/InstrumentPanel.tsx";
import { DrumKitPanel } from "../../pages/Synth/parts/DrumKitPanel.tsx";
import type { Owner } from "../../pages/Synth/fx.ts";
import { faceFor, hasCustomFace, type FaceHistory, type FaceProps, type ParamBridge } from "@creation-studio/plugin-ui";
import { drumkitMedia } from "./drumkitMedia.ts";
import { oracleHostFor } from "../../pages/Synth/oracle.ts";
import { appendEffect, FxStrip } from "./FxStrip.tsx";
import { isDeskDrag, readEffectDrag } from "../drag.ts";
import { forgetFacePresets, loadFacePresets, type FacePresets } from "./presets.ts";
import type { OracleHost } from "@creation-studio/plugin-ui/instruments/oracle";
import "@creation-studio/plugin-ui/kit.css";
import "@creation-studio/plugin-ui/proeq.css";
import "@creation-studio/plugin-ui/profilter.css";
import "@creation-studio/plugin-ui/procomp.css";
import "@fontsource/barlow-condensed/400.css";
import "@fontsource/barlow-semi-condensed/400.css";
import "@fontsource/barlow-semi-condensed/500.css";
import "@fontsource/barlow-condensed/600.css";
import { specOf } from "../catalog.ts";
import { faceFitted, openPlugin, wantsFaceFit, workspaceStore } from "../workspace.ts";
import "./plugin.css";

/** The node a window shows: a Plugin window's node, or an Instrument window's channel head. */
export function frameAddress(song: Song, w: Pick<WindowState, "type" | "ref">): NodeAddress | undefined {
  if (w.ref.kind === "node") return nodeAt(song, w.ref.address) ? w.ref.address : undefined;
  if (w.type === "instrument" && w.ref.kind === "channel") {
    const id = w.ref.id;
    const channel = song.channels.find((c) => c.id === id);
    const head = channel && headNode(channel);
    return head ? { owner: { kind: "channel", id }, patch: "instrument", node: head.id } : undefined;
  }
  return undefined;
}

const ownerOf = (a: NodeAddress): Owner => a.owner.kind === "master" ? { kind: "master", id: "master" } : { kind: a.owner.kind, id: a.owner.id };
const ownerName = (song: Song, a: NodeAddress) => a.owner.kind === "master" ? "Master" : a.owner.kind === "bus"
  ? song.buses.find((b) => b.id === (a.owner as { id: string }).id)?.name ?? "Bus"
  : song.channels.find((c) => c.id === (a.owner as { id: string }).id)?.name ?? "Track";

/** Modules whose face is still the phone's editor: the custom-glass five (until their glass is registered) and the Sample Synth. */
const INTERIM = new Set(["proeq", "profilter", "acid", "fm", "drumkit", "samplesynth"]);

function faceOf(song: Song, a: NodeAddress, module: string, bridge: ParamBridge | undefined, history: FaceHistory): ReactNode {
  if (bridge && (!INTERIM.has(module) || hasCustomFace(module))) {
    const Face = faceFor(bridge.spec) as React.ComponentType<FaceProps & { media?: unknown; oracle?: OracleHost }>;
    // The Drum Kit face reads its pads' names and waveforms from the host (drumkitMedia.ts).
    const media = module === "drumkit" && a.owner.kind === "channel" ? drumkitMedia(a.owner.id) : undefined;
    // The Oracle face reads its grid and play state from the host (oracle.ts), never the song or the engine.
    const oracle = module === "oracle" && a.owner.kind === "channel" ? oracleHostFor(a.owner.id) : undefined;
    return <Face bridge={bridge} history={history} onOpenTool={() => { workspaceStore.getState().open("samples"); }} {...(media ? { media } : {})} {...(oracle ? { oracle } : {})} />;
  }
  return interimFace(song, a, module);
}

/** The interim face: the editor the phone has for this module, until its kit face lands. */
function interimFace(song: Song, a: NodeAddress, module: string): ReactNode {
  if (a.patch === "inserts" && module === "proeq") return <ProEqEditor owner={ownerOf(a)} node={a.node} />;
  if (a.patch === "inserts" && module === "profilter") return <ProFilterEditor owner={ownerOf(a)} node={a.node} />;
  if (a.patch === "instrument" && a.owner.kind === "channel") {
    const id = a.owner.id, index = song.channels.findIndex((c) => c.id === id);
    const back = () => { workspaceStore.getState().open("rack"); };
    return module === "drumkit" ? <DrumKitPanel channelId={id} index={index} onBack={back} /> : <InstrumentPanel channelId={id} index={index} onBack={back} />;
  }
  return <p className="desk-plugin-pending">The {moduleLabel(module)} face could not be built: its module description is missing.</p>;
}

/** A Plugin window opened without a node: a list of every module in the song to open. */
function Chooser({ song }: { song: Song }) {
  const nodes = [...allNodes(song)];
  if (nodes.length === 0) return <p className="desk-plugin-pending">This song has no instruments or effects yet. Add one from the browser.</p>;
  return <div className="desk-plugin-chooser"><p>Choose a module to open.</p><ul>{nodes.map(({ address, node }) =>
    <li key={addressKey(address)}><button data-sag-id={sagIds.browser("nodes", addressKey(address))} type="button" onClick={() => openPlugin(address)}>{ownerName(song, address)}, {moduleLabel(node.module.id)}</button></li>)}</ul></div>;
}

export function PluginFrame({ window: w }: { window: WindowState }) {
  const song = useSynth((s) => s.song);
  const canUndo = useSynth((s) => s.undoStack.length > 0);
  const canRedo = useSynth((s) => s.redoStack.length > 0);
  // The song's history: a face's Undo is the song's Undo, the same as Ctrl+Z.
  const history: FaceHistory = { onUndo: () => synthStore.getState().undo(), onRedo: () => synthStore.getState().redo(), canUndo, canRedo };
  const address = frameAddress(song, w);
  const key = address ? addressKey(address) : undefined;
  const node = address ? nodeAt(song, address) : undefined;
  const module = node?.module.id;
  const spec = module ? specOf(module) : undefined;
  // The module's presets (and an instrument's Sounds), loaded before the bridge so the preset strip lists them at once.
  const [presets, setPresets] = useState<FacePresets | undefined>(undefined);
  const [chainDropActive, setChainDropActive] = useState(false);
  useEffect(() => {
    if (!module) return;
    let live = true;
    setPresets(undefined);
    loadFacePresets(module, address?.patch === "instrument").then((p) => { if (live) setPresets(p); }, () => { if (live) setPresets({ presets: [], sounds: [] }); });
    return () => { live = false; };
  }, [module, address?.patch]);
  // One bridge per bound node; the faces read it (the interim editors still use their own paths).
  const bound = useMemo(() => (address && spec && presets ? studioBridge(address, spec, { presets: () => presets.presets, sounds: () => presets.sounds, fetch,
    reloadPresets: () => { forgetFacePresets(spec.id); return loadFacePresets(spec.id, address.patch === "instrument"); },
  }) : undefined), [key, spec, presets]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => bound?.dispose(), [bound]);
  useEffect(() => bound && !w.minimised ? bindSagBridge(w.id, bound.agent) : undefined, [bound, w.id, w.minimised]);
  const faceBox = useRef<HTMLDivElement>(null);
  const scale = w.scale ?? 1;
  // Fit the window to its face once the face has drawn: just after opening, and after a face-size change (the user's).
  useEffect(() => {
    if (!presets || w.minimised || !wantsFaceFit(w.id)) return;
    if (w.maximised || w.detached) { faceFitted(w.id); return; }
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => {
      const box = faceBox.current;
      if (!box) return;
      // The body includes the instrument's effect strip, so a fit-to-face window has room
      // for the complete sound path rather than hiding the strip below the initial frame.
      const delta = Math.round(box.scrollHeight - box.clientHeight);
      const ws = workspaceStore.getState(), now = ws.windows.find((x) => x.id === w.id);
      if (now && Math.abs(delta) > 2) ws.geometry(w.id, { x: now.x, y: now.y, w: now.w, h: now.h + delta });
      faceFitted(w.id);
    }); });
    return () => cancelAnimationFrame(frame);
  }, [presets, bound, scale, w.id, w.minimised, w.maximised, w.detached]);
  if (w.ref.kind === "song") return <Chooser song={song} />;
  // A minimised face is unmounted: its spectrum feed, frame loop and read-back poll stop, and its feed slot frees (DK4 review 4).
  if (w.minimised) return null;
  if (!address || !node || !module) return <p className="desk-plugin-pending">This module is no longer in the song.</p>;
  const bypass = (on: boolean) => synthStore.getState().edit(`${moduleLabel(module)} ${on ? "bypass" : "on"}`, [{ op: "set_bypass", address, on }]);
  const chainDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!isDeskDrag(event.dataTransfer)) return;
    event.preventDefault();
    setChainDropActive(true);
  };
  const chainDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setChainDropActive(false);
  };
  const chainDrop = (event: DragEvent<HTMLDivElement>) => {
    setChainDropActive(false);
    if (!isDeskDrag(event.dataTransfer)) return;
    event.preventDefault();
    const effect = readEffectDrag(event.dataTransfer);
    if (!effect || address.patch !== "instrument" || address.owner.kind !== "channel") return;
    event.stopPropagation();
    try {
      const next = appendEffect(song, address.owner.id, effect.module);
      synthStore.getState().edit(`Add ${effect.module}`, next.commands);
    } catch { /* A stale window cannot accept an insert. */ }
  };
  return <div className="desk-plugin" data-node={key} data-bridge-owner={w.id}>
    <div className="desk-plugin-strip">
      <span className="desk-plugin-name" />
      {address.patch === "inserts" && !spec?.params.some((p) => p.name === "bypass") && <button type="button" aria-pressed={node.bypass} onClick={() => bypass(!node.bypass)} data-hint="Bypass: the effect stays in its slot, silent">Bypass</button>}
      <span className="desk-plugin-scale" role="radiogroup" aria-label="Face size">
        {PLUGIN_SCALES.map((s) => <button key={s} type="button" role="radio" aria-checked={scale === s} onClick={() => workspaceStore.getState().setScale(w.id, s)}>{Math.round(s * 100)} %</button>)}
      </span>
    </div>
    <div ref={faceBox} className={`desk-plugin-body${chainDropActive ? " is-fx-drop" : ""}`} onDragEnter={address.patch === "instrument" ? chainDragOver : undefined} onDragOver={address.patch === "instrument" ? chainDragOver : undefined} onDragLeave={address.patch === "instrument" ? chainDragLeave : undefined} onDrop={address.patch === "instrument" ? chainDrop : undefined}>
      <div className="desk-plugin-face" style={{ zoom: scale }}>{!presets ? <p className="desk-plugin-pending">Loading…</p> : faceOf(song, address, module, bound?.bridge, history)}</div>
      {address.patch === "instrument" && address.owner.kind === "channel" && <FxStrip song={song} channelId={address.owner.id} />}
    </div>
  </div>;
}
