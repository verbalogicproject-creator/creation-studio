// The preset chip and the Sound sheet. Every instrument panel has the chip (its current Sound's name, or Custom once a parameter differs);
// tapping it opens the sheet: search, tag chips, the Sounds of this module (factory first, then the user's), each with a key that plays a note
// and a Load key. Load is ONE undoable envelope (sounds.ts loadSoundCommands). "Save as Sound…" keeps the track's instrument (and, if chosen, its
// effects, sends, duck and macro cables) as the user's own Sound. Presets first: the first time a panel opens in a session on a track that is not
// any Sound yet, the sheet is shown before the knobs (a setting in the Dev panel, on by default).
import type { Sound } from "@creation-studio/synth";
import { useEffect, useMemo, useRef, useState } from "react";
import { auditionNote, liveParam } from "../audio.ts";
import { auditionLabel, auditionPlan, type AuditionPlan } from "../audition.ts";
import { ConfirmSheet } from "../controls/ConfirmSheet.tsx";
import { Key } from "../controls/Key.tsx";
import { Sheet } from "../controls/Sheet.tsx";
import { Tape } from "../controls/Tape.tsx";
import { useModules } from "../modules.ts";
import { moduleLabel, paramValue } from "../params.ts";
import { synthStore, useSynth } from "../store.ts";
import { deleteUserSound, filterSounds, isSound, loadSoundCommands, loadSounds, markOpened, matchSound, previewNote, saveUserSound, shouldOpenOnPresets, soundFromChannel, tagsOf, chipLabel, usePresetPrefs, useSounds } from "../sounds.ts";

let restoreTimer: number | undefined;
/**
 * Hear a Sound's row without loading it: its parameters go to the engine live, the note plays, and the track's own values go back after the tail. Nothing is
 * committed. A second row pressed meanwhile starts from the track's real values again (the restore reads the song, not the last audition).
 */
function playSound(channelId: string, moduleId: string, plan: Extract<AuditionPlan, { mode: "live" }>) {
  window.clearTimeout(restoreTimer);
  const target = (param: string) => ({ kind: "instrument", channel: channelId, param }) as const;
  for (const [param, v] of Object.entries(plan.values)) liveParam(target(param), v);
  void auditionNote(channelId, previewNote(moduleId), 100, plan.holdMs);
  restoreTimer = window.setTimeout(() => {
    const song = synthStore.getState().song;
    for (const param of Object.keys(plan.values)) {
      const v = paramValue(song, target(param));
      if (v !== undefined) liveParam(target(param), v);
    }
  }, plan.restoreMs);
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/** The chip under the panel's title. It loads the Sounds, and opens the sheet by itself the first time (presets first). */
export function SoundChip({ channelId, moduleId }: { channelId: string; moduleId: string }) {
  const song = useSynth((s) => s.song);
  const list = useSounds((s) => s.list);
  const status = useSounds((s) => s.status);
  const facts = useModules((s) => s.facts[moduleId]);
  const [open, setOpen] = useState(false);
  const matched = useMemo(() => matchSound(song, channelId, list.filter((s) => s.module.id === moduleId), facts), [song, channelId, list, moduleId, facts]);
  const label = chipLabel(matched);
  const first = useRef(true);
  useEffect(() => {
    void loadSounds();
  }, []);
  useEffect(() => {
    if (!first.current || status === "idle" || status === "loading") return;
    first.current = false;
    const prefs = usePresetPrefs.getState();
    // Nothing to choose from (no Sounds for this module, or the server is away): the knobs first.
    if (status === "ready" && list.some((s) => s.module.id === moduleId) && shouldOpenOnPresets(prefs, channelId, matched !== undefined)) setOpen(true);
    markOpened(channelId);
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <Key ctl="panel.sound" label={`Sound: ${label}`} ariaLabel={`Sound: ${label}. Tap to choose a Sound.`} title="Presets" onClick={() => setOpen(true)} />
      {open && <SoundSheet open onClose={() => setOpen(false)} channelId={channelId} moduleId={moduleId} />}
    </>
  );
}

export function SoundSheet({ open, onClose, channelId, moduleId }: { open: boolean; onClose: () => void; channelId: string; moduleId: string }) {
  return (
    <Sheet open={open} onClose={onClose} label="Sounds" ctl="sound.sheet" tall title={<><Tape size="m">Sounds</Tape><span className="cs-entry__sub">{moduleLabel(moduleId)}</span></>}>
      <SoundContent channelId={channelId} moduleId={moduleId} onDone={onClose} />
    </Sheet>
  );
}

/** The sheet's content. `given` shows a song and a list instead of the live ones (tests); `view` starts on the save form. */
export function SoundContent({ channelId, moduleId, onDone, given, view: startView = "list" }: { channelId: string; moduleId: string; onDone?: () => void; given?: { song: import("@creation-studio/synth").Song; list: Sound[] }; view?: "list" | "save" }) {
  const liveSong = useSynth((s) => s.song);
  const liveList = useSounds((s) => s.list);
  const status = useSounds((s) => s.status);
  const error = useSounds((s) => s.error);
  const facts = useModules((s) => s.facts[moduleId]);
  const song = given?.song ?? liveSong;
  const list = given?.list ?? liveList;
  const [view, setView] = useState<"list" | "save">(startView);
  const [query, setQuery] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const [deleting, setDeleting] = useState<Sound | undefined>(undefined);
  const channel = song.channels.find((c) => c.id === channelId);
  const shown = useMemo(() => filterSounds(list, moduleId, query, tags), [list, moduleId, query, tags]);
  const allTags = useMemo(() => tagsOf(list, moduleId), [list, moduleId]);
  const hasData = Object.keys(channel?.instrument?.nodes[0]?.state.data ?? {}).some((k) => k === "pads" || k === "sample");

  const load = (s: Sound, o: { stay?: boolean } = {}) => {
    const commands = loadSoundCommands(synthStore.getState().song, channelId, s);
    if (commands === undefined) return setProblem("That track has no instrument to load a Sound on.");
    setProblem(undefined);
    if (!synthStore.getState().edit(`Load Sound ${s.name}`, commands)) return setProblem(synthStore.getState().error ?? "That Sound could not be loaded.");
    if (o.stay !== true) return onDone?.();
    // "Load to hear": the engine rebuilds with the new sample (a short fade), then the note plays.
    window.setTimeout(() => void auditionNote(channelId, previewNote(moduleId), 100, 200), 700);
  };
  const hear = (s: Sound) => {
    const plan = auditionPlan(synthStore.getState().song, channelId, s, facts);
    if (plan.mode === "live") playSound(channelId, moduleId, plan);
    else load(s, { stay: true });
  };

  if (view === "save") return <SaveForm channelId={channelId} moduleId={moduleId} song={song} hasData={hasData} onBack={() => setView("list")} onSaved={() => setView("list")} />;

  return (
    <div className="cs-conn" data-ctl="sound">
      <input className="cs-conn__select" type="search" data-ctl="sound.search" aria-label="Search Sounds" placeholder="Search by name or tag" value={query} onChange={(e) => setQuery(e.target.value)} />
      {allTags.length > 0 && (
        <div className="cs-seg cs-seg--wrap" role="group" aria-label="Tags">
          {allTags.map((t) => (
            <Key key={t} ctl={`sound.tag.${slug(t)}`} toggle on={tags.includes(t)} label={t} onClick={() => setTags(tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t])} />
          ))}
        </div>
      )}
      {problem !== undefined && (
        <div className="cs-banner cs-banner--error" role="alert" data-ctl="sound.problem">
          {problem}
        </div>
      )}
      {given === undefined && status === "error" && (
        <div className="cs-banner cs-banner--error" role="alert" data-ctl="sound.error">
          The Sounds could not be read ({error}). Check that the studio server is running.
          <Key ctl="sound.retry" label="Try again" onClick={() => void loadSounds(true)} />
        </div>
      )}
      {given === undefined && status === "loading" && (
        <p className="cs-panel__msg" role="status" data-ctl="sound.loading">
          Reading the Sounds…
        </p>
      )}
      {shown.length === 0 && status !== "loading" ? (
        <p className="cs-panel__msg" data-ctl="sound.empty">
          {list.some((s) => s.module.id === moduleId) ? "No Sound matches. Clear the search or a tag." : "No Sounds for this instrument yet. Save one with “Save as Sound…”."}
        </p>
      ) : (
        <ul className="cs-ctx" aria-label="Sounds">
          {shown.map((s) => {
            const loaded = isSound(song, channelId, s, facts);
            return (
              <li key={s.id} className="cs-fx__sec" data-ctl={`sound.row.${s.id}`} data-origin={s.origin}>
                <div className="cs-conn__head">
                  <Tape size="s">{s.name}</Tape>
                  <span className="cs-chip">{s.origin === "factory" ? "Factory" : "Yours"}</span>
                  {loaded && (
                    <span className="cs-chip" data-ctl={`sound.row.${s.id}.loaded`}>
                      Loaded
                    </span>
                  )}
                </div>
                {s.description !== undefined && <p className="cs-conn__note">{s.description}</p>}
                {s.tags.length > 0 && <p className="cs-conn__note" data-ctl={`sound.row.${s.id}.tags`}>{s.tags.join(" · ")}</p>}
                <div className="cs-conn__mode">
                  {(() => {
                    const plan = auditionPlan(song, channelId, s, facts);
                    return (
                      <Key
                        ctl={`sound.row.${s.id}.play`}
                        variant="ghost"
                        label={auditionLabel(plan)}
                        ariaLabel={plan.mode === "live" ? `Hear ${s.name} on ${channel?.name ?? "the track"}: plays a note with this Sound's values, then puts the track's own back` : `Load ${s.name} to hear it: ${plan.reason}`}
                        title={plan.mode === "load" ? plan.reason : undefined}
                        onClick={() => hear(s)}
                      />
                    );
                  })()}
                  <Key ctl={`sound.row.${s.id}.load`} label="Load" ariaLabel={`Load ${s.name}`} onClick={() => load(s)} />
                  {s.origin === "user" && <Key ctl={`sound.row.${s.id}.delete`} variant="danger" label="Delete" ariaLabel={`Delete ${s.name}`} onClick={() => setDeleting(s)} />}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div className="cs-conn__mode">
        <Key ctl="sound.save" label="Save as Sound…" onClick={() => setView("save")} />
      </div>
      <ConfirmSheet
        open={deleting !== undefined}
        ctl="sound.delete"
        title={deleting === undefined ? "Delete" : `Delete ${deleting.name}`}
        message="This removes your Sound from the data folder, for every song. Tracks that already use it keep their sound."
        action={deleting === undefined ? "Delete" : `Delete ${deleting.name}`}
        onConfirm={() => {
          const s = deleting;
          setDeleting(undefined);
          if (s !== undefined) void deleteUserSound(s.id).then((why) => setProblem(why));
        }}
        onClose={() => setDeleting(undefined)}
      />
    </div>
  );
}

function SaveForm({ channelId, moduleId, song, hasData, onBack, onSaved }: { channelId: string; moduleId: string; song: import("@creation-studio/synth").Song; hasData: boolean; onBack: () => void; onSaved: () => void }) {
  const [name, setName] = useState(`My ${moduleLabel(moduleId)}`);
  const [tagText, setTagText] = useState("");
  const [effects, setEffects] = useState(true);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const channel = song.channels.find((c) => c.id === channelId);
  const ok = name.trim() !== "" && !busy;
  const save = async () => {
    const tags = tagText.split(",").map((t) => t.trim()).filter((t) => t !== "");
    const draft = soundFromChannel(synthStore.getState().song, channelId, { name, tags, withEffects: effects });
    if (draft === undefined) return setProblem("That track has no instrument to save.");
    setBusy(true);
    const r = await saveUserSound(draft);
    setBusy(false);
    if ("problem" in r) return setProblem(r.problem);
    onSaved();
  };
  return (
    <form className="cs-conn" data-ctl="sound.savepage" onSubmit={(e) => { e.preventDefault(); if (ok) void save(); }}>
      <Key ctl="sound.save.cancel" variant="ghost" label="Back" onClick={onBack} />
      {problem !== undefined && (
        <div className="cs-banner cs-banner--error" role="alert" data-ctl="sound.problem">
          {problem}
        </div>
      )}
      <label className="cs-field">
        <span className="cs-knob__name">Name</span>
        <input className="cs-conn__select" data-ctl="sound.save.name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="cs-field">
        <span className="cs-knob__name">Tags, separated by commas</span>
        <input className="cs-conn__select" data-ctl="sound.save.tags" value={tagText} placeholder="psy, bass, rolling" onChange={(e) => setTagText(e.target.value)} />
      </label>
      <div className="cs-seg" role="group" aria-label="What to include">
        <Key ctl="sound.save.include.instrument" toggle on={!effects} label="Instrument only" onClick={() => setEffects(false)} />
        <Key ctl="sound.save.include.effects" toggle on={effects} label="With effects and sends" onClick={() => setEffects(true)} />
      </div>
      <p className="cs-conn__note" data-ctl="sound.save.note">
        {effects ? `Keeps ${channel?.name ?? "the track"}'s instrument, its effects, sends and duck.` : `Keeps ${channel?.name ?? "the track"}'s instrument only.`}
        {hasData ? " The sample data goes with it." : ""} The macros and their cables on the track go with it.
      </p>
      <Key ctl="sound.save.go" label="Save" disabled={!ok} onClick={() => void save()} />
    </form>
  );
}
