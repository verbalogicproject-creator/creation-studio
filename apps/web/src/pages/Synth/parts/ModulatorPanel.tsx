// Modulators on screen. The STRIP at the top of the Macros tab lists every modulator of the song as a tile: its name, its track's colour and name, and a trace of its
// last second (the engine's live value, `transport.watch("<channel>/<node>", "value")`). A tap opens the PANEL, built from the module's descriptor: the LFO's shape
// (segmented keys), Sync as a stepper with the note value's name, Rate, Phase, Retrigger and Smooth; the follower's source track, Attack, Release and Floor;
// the random source's Sync, Rate, Retrigger and Glide. "Cables…" opens the cable sheet with the modulator as the source. The engine applies the cables.
import { addressKey } from "@creation-studio/synth";
import { portAnchor } from "@creation-studio/plugin-ui";
import { Wire } from "./Wire.tsx";
import { createContext, useContext, useEffect, useMemo, useState, type ComponentType, type SelectHTMLAttributes } from "react";
import { modulatorValue, useAudio } from "../audio.ts";
import { ConfirmSheet } from "../controls/ConfirmSheet.tsx";
import { Key } from "../controls/Key.tsx";
import { Knob } from "../controls/Knob.tsx";
import { Sheet } from "../controls/Sheet.tsx";
import { Stepper } from "../controls/Stepper.tsx";
import { Tape } from "../controls/Tape.tsx";
import { controlFor, taperOf, type ControlModel } from "../layouts.ts";
import { MOD_ITEMS, TRACE_LENGTH, followedChannel, kindLabel, modParamsCommand, modSourceCommand, modValue, modulatorsOf, pushTrace, removeModulatorCommands, tracePoints, type ModNode } from "../mods.ts";
import { loadModuleFacts, moduleFacts, useModules } from "../modules.ts";
import { setTouched } from "../audio.ts";
import { synthStore, useSynth } from "../store.ts";
import { connectionsFrom } from "../bay.ts";
import { channelCap } from "../tracks.ts";
import { CableSheet } from "./CableSheet.tsx";

/** Desk bodies provide visibility without coupling the reusable panels to workspace state. */
export const PanelVisibility = createContext(true);
export const panelPolling = (visible: boolean, playing: boolean) => visible && playing;

const COLOUR: Record<string, string> = { red: "var(--cs-cap-red)", yellow: "var(--cs-cap-yellow)", blue: "var(--cs-cap-blue)", white: "var(--cs-cap-white)", green: "var(--cs-cap-green)" };
type SelectControl = "select" | ComponentType<SelectHTMLAttributes<HTMLSelectElement>>;

/** The last second of a modulator's live value, 20 readings a second while the transport plays. */
export function useTrace(channel: string, node: string, playing: boolean): number[] {
  const [trace, setTrace] = useState<number[]>([]);
  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      const v = modulatorValue(channel, node);
      if (v !== undefined) setTrace((t) => pushTrace(t, v));
    }, 1000 / TRACE_LENGTH);
    return () => window.clearInterval(id);
  }, [channel, node, playing]);
  return trace;
}

function Tile({ mod, song, onOpen }: { mod: ModNode; song: ReturnType<typeof synthStore.getState>["song"]; onOpen: () => void }) {
  const playing = useAudio((s) => s.playing);
  const visible = useContext(PanelVisibility);
  const trace = useTrace(mod.channel, mod.node, panelPolling(visible, playing));
  const track = song.channels.findIndex((c) => c.id === mod.channel);
  const channel = song.channels[track];
  const cables = connectionsFrom(song, mod.source).length;
  const cap = channel === undefined ? "white" : channelCap(channel, track);
  const shown = playing ? trace : [];
  return (
    <button type="button" className="cs-modtile" data-ctl={`mod.tile.${mod.channel}.${mod.node}`} aria-label={`${mod.name} on ${mod.location}, ${cables} ${cables === 1 ? "cable" : "cables"}. Tap to open.`} onClick={onOpen} style={{ ["--mod" as string]: COLOUR[cap] ?? "var(--cs-alu-dim)" }}>
      <span className="cs-modtile__name">{mod.name}</span>
      <svg viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true" className="cs-modtile__trace">
        <line x1="0" y1="27" x2="100" y2="27" stroke="var(--cs-seam)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        {shown.length > 1 ? <polyline points={tracePoints(shown, 100, 26)} fill="none" stroke="var(--mod)" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" /> : null}
      </svg>
      <span className="cs-modtile__meta">{`${mod.location} · ${cables} ${cables === 1 ? "cable" : "cables"}${playing ? "" : " · stopped"}`}</span>
    </button>
  );
}

/** The strip: every modulator of the song, above the grid. Nothing when there are none. */
export function ModulatorStrip({ given, onOpen, Select = "select", onOpenCableTarget }: { given?: ReturnType<typeof synthStore.getState>["song"]; onOpen?: (channel: string, node: string) => void; Select?: SelectControl; onOpenCableTarget?: (target: import("@creation-studio/synth").ConnectionTarget) => void }) {
  const live = useSynth((s) => s.song);
  const song = given ?? live;
  const mods = useMemo(() => modulatorsOf(song), [song]);
  const [open, setOpen] = useState<{ channel: string; node: string } | undefined>(undefined);
  if (mods.length === 0) return null;
  return (
    <section className="cs-modstrip" data-ctl="mod.strip" aria-label="Modulators">
      <span className="cs-knob__name">Modulators</span>
      <div className="cs-modstrip__row">
        {mods.map((m) => (
          <Tile key={`${m.channel}/${m.node}`} mod={m} song={song} onOpen={() => { if (onOpen === undefined) setOpen({ channel: m.channel, node: m.node }); else onOpen(m.channel, m.node); }} />
        ))}
      </div>
      {open !== undefined && <ModulatorSheet open onClose={() => setOpen(undefined)} channel={open.channel} node={open.node} Select={Select} onOpenCableTarget={onOpenCableTarget} />}
    </section>
  );
}

function ModControl({ song, mod, model, choices }: { song: ReturnType<typeof synthStore.getState>["song"]; mod: ModNode; model: ControlModel; choices?: string[] }) {
  const shown = modValue(song, mod.channel, mod.node, model.param, model.native.default);
  const set = (v: number) => {
    const cmd = modParamsCommand(synthStore.getState().song, mod.channel, mod.node, { [model.param]: Number((v / model.scale).toFixed(6)) });
    if (cmd !== undefined) synthStore.getState().edit(`${mod.name} ${model.label}`, [cmd]);
  };
  const ctl = `mod.${mod.node}.${model.param}`;
  if (model.control === "stepper" && choices !== undefined) return <Stepper ctl={ctl} label={model.label} names={choices} value={shown} min={model.native.min} onChange={set} />;
  if (model.control === "steps" && choices !== undefined) {
    const base = model.native.min;
    return (
      <div className="cs-field cs-steps" data-ctl={ctl} role="group" aria-label={model.label}>
        <span className="cs-knob__name">{model.label}</span>
        <div className="cs-seg cs-seg--wrap">
          {choices.map((text, i) => (
            <Key key={text} ctl={`${ctl}.${i}`} toggle on={Math.round(shown) === base + i} label={text} ariaLabel={`${model.label}: ${text}`} onClick={() => set(base + i)} />
          ))}
        </div>
      </div>
    );
  }
  if (model.control === "switch") return <Key ctl={ctl} toggle on={shown >= 0.5} label={model.label} onClick={() => set(shown >= 0.5 ? 0 : 1)} />;
  return <Knob ctl={ctl} label={model.label} size="md" value={shown * model.scale} spec={model.spec} taper={taperOf(model)} onCommit={set} onTouch={setTouched} />;
}

/** The panel's content for one modulator. `given` shows a song instead of the live one (tests). */
export function ModulatorContent({ channel, node, given, onClose, Select = "select", onOpenCableTarget }: { channel: string; node: string; given?: ReturnType<typeof synthStore.getState>["song"]; onClose?: () => void; Select?: SelectControl; onOpenCableTarget?: (target: import("@creation-studio/synth").ConnectionTarget) => void }) {
  const live = useSynth((s) => s.song);
  const song = given ?? live;
  const mod = modulatorsOf(song).find((m) => m.channel === channel && m.node === node);
  const type = mod?.type;
  const stored = useModules((s) => (type === undefined ? undefined : s.facts[type]));
  const facts = stored ?? (type === undefined ? undefined : moduleFacts(type));
  const [cabling, setCabling] = useState(false);
  const [removing, setRemoving] = useState(false);
  useEffect(() => {
    if (type !== undefined && given === undefined) void loadModuleFacts([type]);
  }, [type, given]);
  if (mod === undefined || type === undefined) return <p className="cs-panel__msg" data-ctl="mod.missing">That modulator is not in the song any more.</p>;
  const cables = connectionsFrom(song, mod.source).length;
  const sync = modValue(song, channel, node, "sync", 0);
  const followed = followedChannel(song, channel, node);
  return (
    <div className="cs-conn cs-mod" data-ctl="mod.panel" data-kind={type}>
      <div className="cs-conn__head">
        <Tape size="s" ctl="mod.name">
          {mod.name}
        </Tape>
        <span className="cs-chip">{mod.location}</span>
        <span className="cs-chip">{kindLabel(type)}</span>
      </div>
      {type === "envfollow" && (
        <label className="cs-field">
          <span className="cs-knob__name">Follows the strip</span>
          <Select
            className="cs-conn__select"
            data-ctl="mod.source"
            aria-label="The strip the follower listens to"
            value={followed}
            onChange={(e) => {
              const cmd = modSourceCommand(synthStore.getState().song, channel, node, e.target.value);
              if (cmd !== undefined) synthStore.getState().edit(`${mod.name} source`, [cmd]);
            }}
          >
            {[...song.channels, ...song.buses, { id: "master", name: "Master" }].map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </label>
      )}
      {facts === undefined ? (
        <p className="cs-panel__msg" role="status" data-ctl="mod.loading">
          Reading the module&apos;s parameters…
        </p>
      ) : (
        <div className="cs-fx__sec" data-ctl="mod.controls">
          {MOD_ITEMS[type].map((item) => {
            const p = facts.parameters.find((x) => x.name === item.param);
            if (p === undefined) return null;
            // Rate counts only while Sync is Free.
            const dim = item.param === "rate_hz" && Math.round(sync) !== 0;
            return (
              <Wire key={item.param} target={{ kind: "insert", owner: channel, node, param: item.param }}><div data-port={portAnchor(addressKey(mod.address), item.param)} className={dim ? "cs-mod__dim" : undefined} data-ctl={`mod.row.${item.param}`}>
                <ModControl song={song} mod={mod} model={controlFor(p, item)} choices={item.choices} />
                {dim && <p className="cs-conn__note">Rate is used while Sync is Free.</p>}
              </div></Wire>
            );
          })}
        </div>
      )}
      <div className="cs-conn__mode">
        <Key ctl="mod.cables" label={`Cables… · ${cables}`} ariaLabel={`Cables from ${mod.name}`} onClick={() => setCabling(true)} />
        <Key ctl="mod.remove" variant="danger" label="Remove" onClick={() => setRemoving(true)} />
      </div>
      <CableSheet open={cabling} onClose={() => setCabling(false)} sources={[mod.source]} home={channel} Select={Select} onOpenTarget={onOpenCableTarget} />
      <ConfirmSheet
        open={removing}
        ctl="mod.confirm"
        title={`Remove ${mod.name}?`}
        message={cables > 0 ? `This removes ${mod.name} and its ${cables} ${cables === 1 ? "cable" : "cables"}. Undo brings ${cables === 1 ? "it" : "them"} back.` : `This removes ${mod.name}. Undo brings it back.`}
        action={`Remove ${mod.name}`}
        onConfirm={() => {
          const cmds = removeModulatorCommands(synthStore.getState().song, channel, node);
          if (cmds !== undefined && synthStore.getState().edit(`Remove ${mod.name}`, cmds)) onClose?.();
          setRemoving(false);
        }}
        onClose={() => setRemoving(false)}
      />
    </div>
  );
}

export function ModulatorSheet({ open, onClose, channel, node, Select = "select", onOpenCableTarget }: { open: boolean; onClose: () => void; channel: string; node: string; Select?: SelectControl; onOpenCableTarget?: (target: import("@creation-studio/synth").ConnectionTarget) => void }) {
  const song = useSynth((s) => s.song);
  const name = useMemo(() => modulatorsOf(song).find((m) => m.channel === channel && m.node === node)?.name ?? "Modulator", [song, channel, node]);
  return (
    <Sheet open={open} onClose={onClose} label={name} ctl="mod.sheet" tall title={<><Tape size="m">{name}</Tape><span className="cs-entry__sub">Modulator</span></>}>
      <ModulatorContent channel={channel} node={node} onClose={onClose} Select={Select} onOpenCableTarget={onOpenCableTarget} />
    </Sheet>
  );
}
