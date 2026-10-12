// "Add the magic" (Lite design): the pad's processing recipe as rows in a bottom sheet. Add a step from a
// menu, move it up or down, remove it, and set its few controls. Preview runs the recipe on the server into a
// temporary file and plays it; Apply stores the result as a new library asset and sets the pad to it in ONE
// command that also keeps the recipe and the ORIGINAL as the asset's parent, so applying again from a
// changed recipe starts from the original, never from the processed file. Revert puts the original back.
// Recipe contract: packages/edit/src/process.ts.
import { InlineTool } from "../../../desk/tools/InlineTool.tsx";
import { useEffect, useMemo, useState } from "react";
import { Key } from "../controls/Key.tsx";
import { Knob } from "../controls/Knob.tsx";
import { logTaper } from "../controls/logic.ts";
import { Sheet } from "../controls/Sheet.tsx";
import { Tape } from "../controls/Tape.tsx";
import { padsOf } from "../drumkit.ts";
import { FX_LABELS, FX_NAMES, STEP_LABELS, STEP_NAMES, addStep, applyMagicCommand, describeStep, moveStep, originalOf, removeStep, revertMagicCommand, setControl, setFxName, stepControls, valueOf, type FxName, type StepControl, type StepName } from "../magic.ts";
import { ensureSample, forgetSample } from "../samples.ts";
import { OfflineError, processSample, type RecipeStepJson } from "../samplesApi.ts";
import { synthStore, useSynth } from "../store.ts";

export type MagicViewProps = {
  pad: number;
  name: string;
  recipe: RecipeStepJson[];
  /** True when the pad was made by the magic before (Revert is offered). */
  processed: boolean;
  status: "idle" | "working" | "error";
  message?: string;
  previewUrl?: string;
  onAdd: (name: StepName) => void;
  onMove: (i: number, dir: -1 | 1) => void;
  onRemove: (i: number) => void;
  onControl: (i: number, c: StepControl, v: number | boolean) => void;
  onFx: (i: number, name: FxName) => void;
  onPreview: () => void;
  onApply: () => void;
  onRevert: () => void;
  onClose: () => void;
};

export function StepControls({ i, step, onControl, ctl = "magic.step" }: { i: number; step: RecipeStepJson; onControl: MagicViewProps["onControl"]; ctl?: string }) {
  return (
    <div className="cs-fx__row cs-magic__controls">
      {stepControls(step).map((c) => {
        const v = valueOf(step, c);
        const id = `${ctl}.${i + 1}.${c.key}`;
        if (c.kind === "switch") return <Key key={c.key} ctl={id} toggle on={v === true} label={c.label} onClick={() => onControl(i, c, v !== true)} />;
        return <Knob key={c.key} ctl={id} label={c.label} size="sm" value={typeof v === "number" ? v : c.spec.default} spec={c.spec} taper={c.log === true ? logTaper(c.spec) : undefined} onCommit={(n) => onControl(i, c, n)} />;
      })}
    </div>
  );
}

export function MagicView(p: MagicViewProps) {
  return (
    <div className="cs-magic" data-ctl="magic">
      <p className="cs-fx__none" data-ctl="magic.hint">
        Steps run in order on the pad&apos;s original sound. Preview does not change the pad; Apply does.
      </p>
      {p.recipe.length === 0 ? (
        <p className="cs-panel__msg" data-ctl="magic.empty">
          No steps yet. Add one below.
        </p>
      ) : (
        <ol className="cs-magic__steps" aria-label="Recipe">
          {p.recipe.map((s, i) => (
            <li key={i} className="cs-fx__sec" data-ctl={`magic.step.${i + 1}`}>
              <div className="cs-magic__head">
                <Tape size="s">
                  {i + 1}. {describeStep(s)}
                </Tape>
                <span className="cs-magic__keys">
                  <Key ctl={`magic.up.${i + 1}`} square variant="ghost" label="↑" ariaLabel={`Move step ${i + 1} up`} disabled={i === 0} onClick={() => p.onMove(i, -1)} />
                  <Key ctl={`magic.down.${i + 1}`} square variant="ghost" label="↓" ariaLabel={`Move step ${i + 1} down`} disabled={i === p.recipe.length - 1} onClick={() => p.onMove(i, 1)} />
                  <Key ctl={`magic.remove.${i + 1}`} square variant="ghost" label="×" ariaLabel={`Remove step ${i + 1}`} onClick={() => p.onRemove(i)} />
                </span>
              </div>
              {s.step === "fx" && (
                <div className="cs-seg cs-magic__fx" role="group" aria-label="Effect">
                  {FX_NAMES.map((n) => (
                    <Key key={n} ctl={`magic.step.${i + 1}.fx.${n}`} toggle on={s.name === n} label={FX_LABELS[n]} onClick={() => p.onFx(i, n)} />
                  ))}
                </div>
              )}
              <StepControls i={i} step={s} onControl={p.onControl} />
            </li>
          ))}
        </ol>
      )}
      <div className="cs-magic__add" role="group" aria-label="Add a step">
        <span className="cs-lbl">Add a step</span>
        <div className="cs-seg cs-magic__menu">
          {STEP_NAMES.map((n) => (
            <Key key={n} ctl={`magic.add.${n}`} variant="ghost" label={STEP_LABELS[n]} onClick={() => p.onAdd(n)} />
          ))}
        </div>
      </div>
      {p.status === "error" && (
        <div className="cs-banner cs-banner--error" role="alert" data-ctl="magic.error">
          {p.message}
        </div>
      )}
      {p.previewUrl !== undefined && <audio className="cs-magic__audio" data-ctl="magic.audio" controls src={p.previewUrl} aria-label="Preview of the processed sound" />}
      <div className="cs-entry__actions cs-magic__foot">
        <Key ctl="magic.preview" variant="ghost" label={p.status === "working" ? "Working…" : "Preview"} disabled={p.status === "working"} onClick={p.onPreview} />
        <Key ctl="magic.apply" label={`Apply to pad ${p.pad}`} disabled={p.status === "working"} onClick={p.onApply} />
      </div>
      <div className="cs-magic__foot">
        <Key ctl="magic.revert" variant="ghost" label="Revert to original" disabled={!p.processed || p.status === "working"} title={p.processed ? undefined : "This pad has not been processed"} onClick={p.onRevert} />
        <Key ctl="magic.close" variant="ghost" label="Close" onClick={p.onClose} />
      </div>
    </div>
  );
}

export function MagicSheet({ open, onClose, desktop = false, channelId, pad }: { desktop?: boolean; open: boolean; onClose: () => void; channelId: string; pad: number }) {
  const sample = useSynth((s) => padsOf(s.song, channelId)[pad - 1] ?? null);
  const bpm = useSynth((s) => s.song.tempo[0]?.bpm ?? 145);
  const [recipe, setRecipe] = useState<RecipeStepJson[]>([]);
  const [status, setStatus] = useState<"idle" | "working" | "error">("idle");
  const [message, setMessage] = useState<string | undefined>(undefined);
  const [previewUrl, setPreviewUrl] = useState<string | undefined>(undefined);
  // Each opening (or a different pad) starts from the pad's own recipe.
  const key = `${open}|${pad}|${sample?.asset.id ?? ""}`;
  useEffect(() => {
    if (open) {
      setRecipe(structuredClone(sample?.recipe ?? []) as RecipeStepJson[]);
      setStatus("idle");
      setMessage(undefined);
      setPreviewUrl(undefined);
    }
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const source = useMemo(() => (sample === null ? undefined : originalOf(sample)), [sample]);

  const fail = (e: unknown) => {
    setStatus("error");
    setMessage(e instanceof OfflineError ? e.message : e instanceof Error ? e.message : String(e));
  };
  const preview = async () => {
    if (source === undefined) return;
    setStatus("working");
    try {
      const r = await processSample(source, recipe, false);
      setPreviewUrl(r.url === undefined ? undefined : `${r.url}?t=${Date.now()}`);
      setStatus("idle");
    } catch (e) {
      fail(e);
    }
  };
  const apply = async () => {
    if (source === undefined) return;
    setStatus("working");
    try {
      const r = await processSample(source, recipe, true);
      if (r.ref === undefined) throw new Error("The server did not return the new sound.");
      const cmd = applyMagicCommand(synthStore.getState().song, channelId, pad, r.ref, recipe);
      if (cmd !== undefined && synthStore.getState().edit(`Pad ${pad} magic`, [cmd])) {
        forgetSample(r.ref.id);
        void ensureSample(r.ref.id);
        setStatus("idle");
        onClose();
      } else throw new Error("The pad could not be changed.");
    } catch (e) {
      fail(e);
    }
  };
  const revert = () => {
    const cmd = revertMagicCommand(synthStore.getState().song, channelId, pad);
    if (cmd !== undefined && synthStore.getState().edit(`Pad ${pad} back to the original`, [cmd])) {
      if (sample !== null) void ensureSample(originalOf(sample));
      onClose();
    }
  };

  const Frame = desktop ? InlineTool : Sheet;
  return (
    <Frame open={open} onClose={onClose} label={`Add the magic to pad ${pad}`} ctl="magic.sheet" tall title={<><Tape size="m">Pad {pad}</Tape><span className="cs-entry__sub">Add the magic</span></>}>
      <MagicView
        pad={pad}
        name={sample?.name ?? `Pad ${pad}`}
        recipe={recipe}
        processed={sample?.recipe !== undefined && sample.asset.parentAsset !== undefined}
        status={status}
        message={message}
        previewUrl={previewUrl}
        onAdd={(n) => setRecipe((r) => addStep(r, n, bpm))}
        onMove={(i, d) => setRecipe((r) => moveStep(r, i, d))}
        onRemove={(i) => setRecipe((r) => removeStep(r, i))}
        onControl={(i, c, v) => setRecipe((r) => setControl(r, i, c, v))}
        onFx={(i, n) => setRecipe((r) => setFxName(r, i, n))}
        onPreview={() => void preview()}
        onApply={() => void apply()}
        onRevert={revert}
        onClose={onClose}
      />
    </Frame>
  );
}
