// The guided Lyria prompt designer: pick a sound type, answer three to five short questions (chips with examples), watch the prompt it builds (free,
// instant, editable), its checks, the model and the price, and press Generate: the only spend. Above the confirm limit a sheet asks first. The result
// card shows the take, what DSP MEASURED in it (tempo, key, loudness: never the model's word), and what to do with it: use it as an audio track, send
// it to the Forge, save it as a Sound, export it. The logic is in designer.ts (tested without a DOM); this file only shows it.
import { decodeWav, rootOf } from "@creation-studio/synth";
import { useEffect, useMemo, useState } from "react";
import { useStore } from "zustand";
import { api, money, type Asset } from "../../../api.ts";
import { ConfirmSheet } from "../controls/ConfirmSheet.tsx";
import { Key } from "../controls/Key.tsx";
import { Sheet } from "../controls/Sheet.tsx";
import { Tape } from "../controls/Tape.tsx";
import { ForgeSheet } from "./ForgeView.tsx";
import { MEASURED_NOTE, STRETCH_NOTE, audioTrackCommands, audioTrackProblem, contextOf, createDesigner, measuredLine, takeSoundDraft, viewOf, type DesignerApi, type DesignerStore } from "../designer.ts";
import { SOUND_TYPES, visibleQuestions, type Question, type SoundTypeId } from "../designer-lib.ts";
import { resolveSampleBytes } from "../samples.ts";
import { toWavAsset } from "../samplesApi.ts";
import { saveUserSound } from "../sounds.ts";
import { synthStore } from "../store.ts";

const realApi: DesignerApi = { models: () => api.models(), estimate: (m, t) => api.estimate(m, t), generate: (b) => api.generate(b), follow: (j, on) => api.follow(j, on) };
const LEVEL: Record<string, string> = { error: "Error", warn: "Warning", tip: "Tip" };
const EXPORT_TO = "~/creation-studio-exports";

function QuestionRow({ store, q }: { store: DesignerStore; q: Question }) {
  const answers = useStore(store, (s) => s.answers);
  const value = answers[q.id] ?? q.default;
  const ctl = `designer.q.${q.id}`;
  return (
    <div className="cs-fx__sec" data-ctl={ctl}>
      <span className="cs-knob__name">{q.label}</span>
      {q.kind === "chips" && (
        <div className="cs-seg cs-seg--wrap" role="group" aria-label={q.label}>
          {q.options!.map((o) => (
            <Key key={o.id} ctl={`${ctl}.${o.id.replace(/[^A-Za-z0-9]+/g, "-")}`} toggle on={String(value) === o.id} label={o.label} onClick={() => store.answer(q.id, o.id)} />
          ))}
        </div>
      )}
      {q.kind === "toggle" && <Key ctl={`${ctl}.toggle`} toggle on={value === true} label={value === true ? "Yes" : "No"} ariaLabel={`${q.label}: ${value === true ? "yes" : "no"}`} onClick={() => store.answer(q.id, value !== true)} />}
      {q.kind === "number" && (
        <label className="cs-field">
          <span className="cs-sr">{q.label}</span>
          <input className="cs-conn__select" type="number" inputMode="decimal" data-ctl={`${ctl}.input`} min={q.min} max={q.max} step={q.step} value={Number(value)} onChange={(e) => store.answer(q.id, e.target.value === "" ? q.default : Number(e.target.value))} />
          {q.unit !== undefined && <span className="cs-conn__note">{q.unit}</span>}
        </label>
      )}
      {q.kind === "text" && (
        <label className="cs-field">
          <span className="cs-sr">{q.label}</span>
          <input className="cs-conn__select" data-ctl={`${ctl}.input`} maxLength={80} value={String(value)} onChange={(e) => store.answer(q.id, e.target.value)} />
        </label>
      )}
      <p className="cs-conn__note">{q.help}</p>
    </div>
  );
}

function ResultCard({ asset, typeId, store }: { asset: Asset; typeId: SoundTypeId | undefined; store: DesignerStore }) {
  const [notice, setNotice] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [forging, setForging] = useState(false);
  const say = (s: string) => setNotice(s);
  const [conform, setConform] = useState(false);
  const useAsTrack = () => {
    const why = audioTrackProblem(synthStore.getState().song, asset.id);
    if (why !== undefined) return say(why);
    const ok = synthStore.getState().edit(`Add audio track ${asset.title}`, audioTrackCommands(synthStore.getState().song, asset, undefined, { conform }));
    say(ok ? "Added as an audio track at the start of the song." : (synthStore.getState().error ?? "That could not be added."));
  };
  const saveSound = async () => {
    setBusy(true);
    try {
      const made = await toWavAsset(asset.id);
      const bytes = await resolveSampleBytes(made.asset.id);
      if (bytes === undefined) return say("The take could not be read back, so its root could not be found.");
      const d = decodeWav(bytes);
      const mono = new Float32Array(d.channels[0]?.length ?? 0);
      for (const ch of d.channels) for (let i = 0; i < mono.length; i++) mono[i]! += (ch[i] ?? 0) / d.channels.length;
      const root = rootOf(mono, d.rate);
      const r = await saveUserSound(takeSoundDraft({ name: asset.title, sample: { id: made.asset.id, provider: "wav", ...(made.ref.licence === undefined ? {} : { licence: made.ref.licence }) }, root, type: typeId }));
      say("problem" in r ? r.problem : `Saved as the Sound “${r.sound.name}” on the Sample Synth${root.pitched ? "" : " (its pitch is a guess: the sound has no clear pitch)"}.`);
    } catch (e) {
      say(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const exportAs = async (profile: "web" | "master", label: string) => {
    setBusy(true);
    try {
      const r = await api.exportTo(asset.id, { to: EXPORT_TO, profile });
      say(`Exported ${label} to ${r.file}.`);
    } catch (e) {
      say(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  void store;
  return (
    <li className="cs-fx__sec" data-ctl={`designer.result.${asset.id}`}>
      <div className="cs-conn__head">
        <Tape size="s">{asset.title}</Tape>
        {asset.duration !== null && <span className="cs-chip">{asset.duration.toFixed(1)} s</span>}
      </div>
      <audio controls preload="none" src={api.audioUrl(asset.id)} data-ctl={`designer.result.${asset.id}.audio`} aria-label={`Play ${asset.title}`} style={{ width: "100%" }} />
      <p className="cs-conn__note" data-ctl={`designer.result.${asset.id}.measured`}>
        {measuredLine(asset)}
      </p>
      <p className="cs-conn__note">{MEASURED_NOTE}</p>
      <p className="cs-conn__note" data-ctl={`designer.result.${asset.id}.prompt`}>
        Prompt used: {asset.prompt}
      </p>
      <div className="cs-conn__mode">
        <Key ctl={`designer.result.${asset.id}.track`} label="Use as audio track" onClick={useAsTrack} />
        {asset.bpm !== null && <Key ctl={`designer.result.${asset.id}.conform`} toggle on={conform} label="Fit to the song's tempo" ariaLabel="Stretch the take from its measured tempo to the song's tempo" onClick={() => setConform(!conform)} />}
      </div>
      <div className="cs-conn__mode">
        <Key ctl={`designer.result.${asset.id}.forge`} variant="ghost" label="Send to the Forge" onClick={() => setForging(true)} />
        <Key ctl={`designer.result.${asset.id}.sound`} variant="ghost" label="Save as Sound" disabled={busy} onClick={() => void saveSound()} />
        <Key ctl={`designer.result.${asset.id}.export.mp3`} variant="ghost" label="Export mp3" disabled={busy} onClick={() => void exportAs("web", "mp3")} />
        <Key ctl={`designer.result.${asset.id}.export.wav`} variant="ghost" label="Export wav" disabled={busy} onClick={() => void exportAs("master", "wav")} />
      </div>
      {conform && asset.bpm !== null && (
        <p className="cs-conn__note" data-ctl={`designer.result.${asset.id}.stretch`}>
          {STRETCH_NOTE}
        </p>
      )}
      {forging && <ForgeSheet open onClose={() => setForging(false)} source={{ id: asset.id, title: asset.title, duration: asset.duration, bpm: asset.bpm, key: asset.key }} />}
      {notice !== undefined && (
        <p className="cs-conn__note" role="status" data-ctl={`designer.result.${asset.id}.notice`}>
          {notice}
        </p>
      )}
    </li>
  );
}

/** The designer's content. `store` is given in tests; the page makes its own. */
export function DesignerContent({ store: given }: { store?: DesignerStore }) {
  const store = useMemo(() => given ?? createDesigner(realApi, () => contextOf(synthStore.getState().song)), [given]);
  const s = useStore(store, (x) => x);
  const song = synthStore.getState().song;
  const v = viewOf(s, contextOf(song));
  useEffect(() => {
    void store.init();
    return () => (store as unknown as { stopFollowing?: () => void }).stopFollowing?.();
  }, [store]);
  // The price: free to ask, asked a moment after the last change.
  useEffect(() => {
    const t = setTimeout(() => void store.refreshEstimate(), 300);
    return () => clearTimeout(t);
  }, [store, s.model, s.type]);

  if (s.type === undefined || v === undefined) {
    return (
      <div className="cs-conn" data-ctl="designer">
        <p className="cs-conn__note">What sound do you want? Nothing is spent until you press Generate.</p>
        <ul className="cs-ctx" aria-label="Sound types">
          {SOUND_TYPES.map((t) => (
            <li key={t.id}>
              <Key
                ctl={`designer.type.${t.id}`}
                className="cs-ctx__key"
                onClick={() => store.pick(t.id)}
                label={
                  <span className="cs-ctx__text">
                    <span className="cs-ctx__label">{t.label}</span>
                    <span className="cs-ctx__hint">{t.blurb}</span>
                  </span>
                }
              />
            </li>
          ))}
        </ul>
      </div>
    );
  }
  const price = s.estimate === undefined ? undefined : money(s.estimate.usd);
  const running = s.phase === "running";
  return (
    <div className="cs-conn" data-ctl="designer" data-type={s.type}>
      <div className="cs-conn__head">
        <Key ctl="designer.back" variant="ghost" label="Sound types" ariaLabel="Back to the sound types" onClick={() => store.pick(undefined)} />
        <Tape size="s">{v.title}</Tape>
      </div>
      {visibleQuestions(s.type, s.answers).map((q) => (
        <QuestionRow key={q.id} store={store} q={q} />
      ))}

      <div className="cs-fx__sec">
        <span className="cs-knob__name">The prompt Lyria will get</span>
        <textarea className="cs-conn__select" style={{ minHeight: 120, padding: 10 }} data-ctl="designer.prompt" aria-label="The prompt. You can edit it." value={v.prompt} onChange={(e) => store.editPrompt(e.target.value)} />
        <div className="cs-conn__mode">
          <Key ctl="designer.rebuild" variant="ghost" label="Rebuild from answers" disabled={s.edited === undefined} onClick={() => store.rebuild()} />
          {s.edited !== undefined && <span className="cs-chip">edited</span>}
        </div>
        <ul className="cs-conn__list" data-ctl="designer.lint" aria-label="Checks">
          {v.lint.length === 0 && <li className="cs-conn__note">No problems found. (These checks are free.)</li>}
          {v.lint.map((l, i) => (
            <li key={i} className="cs-conn__note" data-level={l.level}>
              {LEVEL[l.level]}: {l.message}
            </li>
          ))}
        </ul>
        {v.lengthNote !== undefined && (
          <p className="cs-conn__note" data-ctl="designer.length">
            {v.lengthNote}
          </p>
        )}
      </div>

      <div className="cs-fx__sec">
        <span className="cs-knob__name">Model</span>
        <div className="cs-seg cs-seg--wrap" role="group" aria-label="Model">
          {s.models.map((m) => (
            <Key key={m.id} ctl={`designer.model.${m.id}`} toggle on={s.model === m.id} label={`${m.name}${m.seconds ? `, ${m.seconds} s` : ", full piece"}`} ariaLabel={`${m.name}, ${money(m.usdPerCall ?? 0)} a call`} onClick={() => store.setModel(m.id)} />
          ))}
        </div>
        <p className="cs-conn__note" data-ctl="designer.price" role="status">
          {s.estimate !== undefined ? `Price: ${price} · left today: ${money(s.estimate.leftToday)}${s.estimate.needsConfirm ? " · above your confirm limit, so you will be asked" : ""}` : s.estimateError !== undefined ? `The price could not be read (${s.estimateError}).` : "Reading the price…"}
        </p>
      </div>

      <Key ctl="designer.generate" label={running ? "Generating…" : price === undefined ? "Generate" : `Generate · ${price}`} disabled={!v.canGenerate} title={v.why} onClick={() => store.press()} />
      {v.why !== undefined && !running && (
        <p className="cs-conn__note" data-ctl="designer.why">
          {v.why}
        </p>
      )}
      <p className="cs-conn__note">Nothing is spent until you press Generate.</p>

      {s.events.length > 0 && (
        <ul className="cs-conn__list" data-ctl="designer.progress" aria-label="Progress" role="status">
          {s.events.filter((e) => e.type !== "done").map((e, i) => (
            <li key={i} className="cs-conn__note">
              {e.type === "start" ? "Started." : e.type === "take" ? `Take ${e.take ?? ""} is ready.` : (e.message ?? e.type)}
            </li>
          ))}
        </ul>
      )}
      {s.error !== undefined && (
        <div className="cs-banner cs-banner--error" role="alert" data-ctl="designer.error">
          {s.error}
        </div>
      )}
      {s.results.length > 0 && (
        <ul className="cs-conn__list" data-ctl="designer.results" aria-label="Results">
          {s.results.map((a) => (
            <ResultCard key={a.id} asset={a} typeId={s.type} store={store} />
          ))}
        </ul>
      )}
      <ConfirmSheet
        open={s.confirming}
        ctl="designer.confirm"
        title="Spend money?"
        message={`This generation costs ${price ?? "more than"}, which is above your confirm limit. Nothing is spent until you press the button below.`}
        action={`Generate for ${price ?? ""}`.trim()}
        onConfirm={() => store.confirm()}
        onClose={() => store.cancelConfirm()}
      />
    </div>
  );
}

export function PromptDesigner({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} label="Design a Lyria prompt" ctl="designer.sheet" tall title={<><Tape size="m">Lyria</Tape><span className="cs-entry__sub">Design a sound</span></>}>
      <DesignerContent />
    </Sheet>
  );
}
