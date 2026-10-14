"""ACE-Step 1.5 helper (MIT): text2music, cover, repaint on the turbo model (or base when the task names it); continue on base (STUDIO_GPU_MODEL
says which). Run by the broker with ../ai-music/ace-step/.venv/bin/python; settings are the ones the 2026-10-13 trial
proved on the RTX 3060 (turbo DiT, 1.7B LM on PyTorch, CPU offload of the VAE and text encoder)."""
import os
import shutil
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from studio_gpu import out_file, serve  # noqa: E402

ROOT = os.path.join(os.environ.get("STUDIO_AI_MUSIC", os.path.expanduser("~/Desktop/codex/my_project/ai-music")), "ace-step")
MODEL = os.environ.get("STUDIO_GPU_MODEL", "ace-turbo")


def load():
    os.chdir(ROOT)
    sys.path.insert(0, ROOT)
    from acestep.handler import AceStepHandler
    from acestep.llm_inference import LLMHandler
    dit = AceStepHandler()
    msg, ok = dit.initialize_service(project_root=ROOT, config_path="acestep-v15-base" if MODEL == "ace-base" else "acestep-v15-turbo", device="cuda", offload_to_cpu=True)
    if not ok:
        raise RuntimeError(msg)
    lm = LLMHandler()
    msg, ok = lm.initialize(checkpoint_dir=os.path.join(ROOT, "checkpoints"), lm_model_path="acestep-5Hz-lm-1.7B", backend="pt", device="cuda", offload_to_cpu=True, dtype=None)
    if not ok:
        raise RuntimeError(msg)
    return {"dit": dit, "lm": lm}


def run(state, task, out_dir, progress, cancelled):
    from acestep.inference import GenerationConfig, GenerationParams, generate_music
    kind = task["task"]
    base = dict(caption=task["caption"], seed=task["seed"], thinking=True, lyrics="[Instrumental]", instrumental=True)
    if task.get("bpm") is not None:
        base["bpm"] = task["bpm"]
    if task.get("key"):
        base["keyscale"] = task["key"]
    turbo = MODEL != "ace-base"
    base.update(inference_steps=8 if turbo else 32, guidance_scale=1.0 if turbo else 7.0)
    if kind == "text2music":
        params = GenerationParams(task_type="text2music", duration=task["seconds"], instrumental=task.get("instrumental", True), **{k: v for k, v in base.items() if k != "instrumental"})
    elif kind == "cover":
        params = GenerationParams(task_type="cover", src_audio=task["src"], audio_cover_strength=task.get("strength", 0.5), **({"duration": task["seconds"]} if task.get("seconds") else {}), **base)
    elif kind == "repaint":
        params = GenerationParams(task_type="repaint", src_audio=task["src"], repainting_start=task["start"], repainting_end=task["end"], **base)
    elif kind == "continue":
        params = GenerationParams(task_type="complete", src_audio=task["src"], duration=task["seconds"], **base)
    else:
        raise ValueError(f"ACE-Step can't run {kind}.")
    progress("generating", 0.1)
    work = os.path.join(out_dir, "work")
    result = generate_music(state["dit"], state["lm"], params=params, config=GenerationConfig(batch_size=1, audio_format="wav"), save_dir=work)
    if not result.success or not result.audios:
        raise RuntimeError(result.status_message or "ACE-Step returned no audio.")
    if cancelled():
        return [], {}
    path = os.path.join(out_dir, "main.wav")
    shutil.move(result.audios[0]["path"], path)
    shutil.rmtree(work, ignore_errors=True)
    return [out_file(path)], {"seed": task["seed"], "engineVersion": f"ACE-Step 1.5 {'base' if MODEL == 'ace-base' else 'turbo'}"}


if __name__ == "__main__":
    serve(MODEL, load, {"text2music": run, "cover": run, "repaint": run, "continue": run})
