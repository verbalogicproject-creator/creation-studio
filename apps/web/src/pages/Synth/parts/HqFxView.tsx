import { useEffect } from "react";
import { Key } from "../controls/Key.tsx";
import { Tape } from "../controls/Tape.tsx";
import { insertBypassCommand, insertParamsCommand, ownerKey } from "../fx.ts";
import { HQ_FX, addHqFx, hqFxLabel, hqNodes, hqOwners, moveHqFx, removeHqFx } from "../hqfx.ts";
import { useHqFx } from "../hqfxui.ts";
import { loadModuleFacts, useModules } from "../modules.ts";
import { synthStore, useSynth } from "../store.ts";
import { ProEqEditor } from "./ProEqEditor.tsx";
import { ProFilterEditor } from "./ProFilterEditor.tsx";
import { ProCompEditor } from "./ProCompEditor.tsx";
import "../hqfx.css";

export function HqFxView() {
  const song = useSynth((s) => s.song);
  const pickedOwner = useHqFx((s) => s.owner);
  const pickedNode = useHqFx((s) => s.node);
  const facts = useModules((s) => s.facts);
  useEffect(() => { void loadModuleFacts([...HQ_FX]); }, []);
  const owners = hqOwners(song);
  const owner = owners.find((o) => o.owner.kind === pickedOwner?.kind && o.owner.id === pickedOwner.id)?.owner ?? owners[0]!.owner;
  const nodes = hqNodes(song, owner);
  const selected = nodes.find((n) => n.id === pickedNode) ?? nodes[0];
  const edit = synthStore.getState().edit;
  return <section className="cs-fx cs-hqfx" data-ctl="view.fx" aria-label="High-quality FX">
    <h2><Tape size="m">High-quality FX</Tape></h2>
    <nav className="cs-mx__sel" aria-label="FX target" data-ctl="hqfx.owners">
      {owners.map((o) => <button key={`${o.owner.kind}:${o.owner.id}`} type="button" className={`cs-mx__key${o.owner.kind === owner.kind && o.owner.id === owner.id ? " is-on" : ""}`} aria-pressed={o.owner.kind === owner.kind && o.owner.id === owner.id} data-ctl={`hqfx.owner.${ownerKey(o.owner)}`} onClick={() => useHqFx.setState({ owner: o.owner, node: undefined })}>{o.name}</button>)}
    </nav>
    <div className="cs-fx__row" role="group" aria-label="Add effect">
      {HQ_FX.map((module) => <Key key={module} ctl={`hqfx.add.${module}`} label={`Add ${hqFxLabel(module)}`} disabled={!facts[module]} onClick={() => {
        const added = addHqFx(synthStore.getState().song, owner, module);
        if (added && edit(`Add ${hqFxLabel(module)}`, added.commands)) useHqFx.setState({ owner, node: added.node });
      }} />)}
    </div>
    {!nodes.length && <p className="cs-fx__none">Add an effect to this target to start editing.</p>}
    <ol style={{ listStyle: "none", padding: 0 }} aria-label="HQ inserts in signal order">
      {nodes.map((n, i) => <li key={n.id} className="cs-fx__sec" data-ctl={`hqfx.insert.${n.id}`}>
        <div className="cs-fx__row">
          <Key ctl={`hqfx.select.${n.id}`} label={`${i + 1} · ${hqFxLabel(n.module.id)}`} toggle on={selected?.id === n.id} onClick={() => useHqFx.setState({ owner, node: n.id })} />
          <Key ctl={`hqfx.on.${n.id}`} label="On" toggle on={!n.bypass} ariaLabel="Enable effect in engine" onClick={() => { const cmd = insertBypassCommand(synthStore.getState().song, owner, n.id, !n.bypass); if (cmd) edit("Enable effect", [cmd]); }} />
          {n.module.id === "proeq" && <Key ctl={`hqfx.bypass.${n.id}`} label="Bypass" toggle on={(n.state.params.bypass ?? 0) >= 0.5} ariaLabel="Bypass EQ processing while keeping it in the engine" onClick={() => { const cmd = insertParamsCommand(synthStore.getState().song, owner, n.id, { bypass: (n.state.params.bypass ?? 0) >= 0.5 ? 0 : 1 }); if (cmd) edit("Bypass EQ", [cmd]); }} />}
          <Key ctl={`hqfx.up.${n.id}`} label="↑" ariaLabel="Move effect earlier" disabled={i === 0} onClick={() => edit("Move effect earlier", moveHqFx(synthStore.getState().song, owner, n.id, -1))} />
          <Key ctl={`hqfx.down.${n.id}`} label="↓" ariaLabel="Move effect later" disabled={i === nodes.length - 1} onClick={() => edit("Move effect later", moveHqFx(synthStore.getState().song, owner, n.id, 1))} />
          <Key ctl={`hqfx.remove.${n.id}`} label="Remove" onClick={() => edit("Remove effect and its cables", removeHqFx(synthStore.getState().song, owner, n.id))} />
        </div>
      </li>)}
    </ol>
    <p className="cs-fx__none">On removes the effect from the engine when off. Bypass keeps the effect running with dry output.</p>
    {selected?.module.id === "proeq" && <ProEqEditor owner={owner} node={selected.id} />}
    {selected?.module.id === "profilter" && <ProFilterEditor owner={owner} node={selected.id} />}
    {selected?.module.id === "procomp" && <ProCompEditor owner={owner} node={selected.id} />}
  </section>;
}
