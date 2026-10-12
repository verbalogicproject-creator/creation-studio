// Phone HQ entry uses the same ParamBridge face as the desk. Key routing is a song command.
import { useEffect, useMemo, useState } from "react";
import { moduleSpec, nodeAt, type ModulePreset } from "@creation-studio/synth";
import { ProCompFace } from "@creation-studio/plugin-ui/procomp";
import procompDescriptor from "../../../../public/wam/procomp/descriptor.json?raw";
import "@creation-studio/plugin-ui/kit.css";
import "@creation-studio/plugin-ui/procomp.css";
import { loadFacePresets, type FacePresets } from "../../../desk/plugin/presets.ts";
import { studioBridge } from "../pluginbridge.ts";
import { ownerRefOf } from "../hqfx.ts";
import { type Owner } from "../fx.ts";
import { synthStore, useSynth } from "../store.ts";
import { loadModuleFacts, useModules } from "../modules.ts";

const EMPTY: readonly ModulePreset[] = [];
export function ProCompEditor({ owner, node }: { owner: Owner; node: string }) {
  const song = useSynth((s) => s.song);
  const canUndo = useSynth((s) => s.undoStack.length > 0), canRedo = useSynth((s) => s.redoStack.length > 0);
  const facts = useModules((s) => s.facts.procomp);
  const [presets, setPresets] = useState<FacePresets>();
  useEffect(() => { void loadModuleFacts(["procomp"]); let active = true;
    void loadFacePresets("procomp", false).then((p) => { if (active) setPresets(p); });
    return () => { active = false; };
  }, []);
  const address = useMemo(() => ({ owner: ownerRefOf(owner), patch: "inserts" as const, node }), [owner.kind, owner.id, node]);
  const bound = useMemo(() => facts ? studioBridge(address, moduleSpec("procomp", JSON.parse(procompDescriptor)), { presets: () => presets?.presets ?? EMPTY, fetch }) : undefined, [address, facts, presets]);
  useEffect(() => () => bound?.dispose(), [bound]);
  const selected = nodeAt(song, address);
  if (!bound || !selected) return <p>Loading Pro Compressor…</p>;
  const value = selected.key ? `${selected.key.from.kind}:${selected.key.from.id}` : "";
  return <div className="cs-procomp-editor">
    <label>Sidechain key <select aria-label="Sidechain key" value={value} onChange={(e) => {
      const [kind, id] = e.target.value.split(":");
      const from = id && (kind === "channel" || kind === "bus") ? { kind, id } as const : null;
      synthStore.getState().edit("Pro Compressor sidechain", [{ op: "set_key", address, from, tap: "pre" }]);
    }}><option value="">Internal detector</option>
      {song.channels.filter((c) => owner.kind !== "channel" || c.id !== owner.id).map((c) => <option key={c.id} value={`channel:${c.id}`}>{c.name}</option>)}
      {song.buses.filter((b) => owner.kind !== "bus" || b.id !== owner.id).map((b) => <option key={b.id} value={`bus:${b.id}`}>{b.name}</option>)}
    </select></label>
    <div className="cs-procomp-face-scroll"><ProCompFace bridge={bound.bridge} history={{ canUndo, canRedo, onUndo: () => synthStore.getState().undo(), onRedo: () => synthStore.getState().redo() }} /></div>
  </div>;
}
