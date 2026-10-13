"""MiniMax Music 3 helper (MiniMax-Music3 community licence: show "MiniMax-Music3" in a commercial product; a deal above
$20M a year): spoken quotes and atmospheres. Fits the 12 GB RTX 3060 only in 4-bit: the 8B language model and the
transformer load in bitsandbytes nf4 straight to the GPU (10.0 GB after load, 11.0 GB peak in the 2026-10-13 trial).
Run by the broker with ../ai-music/minimax/.venv/bin/python; weights in ../ai-music/minimax/weights."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from studio_gpu import out_file, serve  # noqa: E402

WEIGHTS = os.path.join(os.environ.get("STUDIO_AI_MUSIC", os.path.expanduser("~/Desktop/codex/my_project/ai-music")), "minimax", "weights")
# The strict wording the trial needed for pure speech (voice 23.7 dB over the background vs 5.5 dB with a loose prompt).
VOICE_ONLY = "A cappella spoken word only, not sung. Voice only: no background music, no drone, no pad, no instruments, no beat, no ambience. Silence between phrases. Dry, close to the microphone."


def load():
    os.environ.setdefault("PYTORCH_CUDA_ALLOC_CONF", "expandable_segments:True")
    import torch
    from diffusers import BitsAndBytesConfig as DiffBnb, ModularPipeline
    from diffusers.models import MiniMaxMusic3Transformer1DModel
    from transformers import AutoModelForCausalLM, BitsAndBytesConfig
    nf4 = dict(load_in_4bit=True, bnb_4bit_quant_type="nf4", bnb_4bit_compute_dtype=torch.bfloat16)
    pipe = ModularPipeline.from_pretrained(WEIGHTS)
    lm = AutoModelForCausalLM.from_pretrained(os.path.join(WEIGHTS, "language_model"), quantization_config=BitsAndBytesConfig(**nf4), dtype=torch.bfloat16, device_map={"": 0}, low_cpu_mem_usage=True)
    tr = MiniMaxMusic3Transformer1DModel.from_pretrained(WEIGHTS, subfolder="transformer", quantization_config=DiffBnb(**nf4), torch_dtype=torch.bfloat16, device_map={"": 0})
    pipe.update_components(language_model=lm, transformer=tr)
    pipe.load_components(names=["condition_encoder", "rvq_depth_decoder", "vocoder", "tokenizer", "scheduler"], dtype=torch.bfloat16)
    for name in ("condition_encoder", "rvq_depth_decoder", "vocoder"):
        getattr(pipe, name).to("cuda")
    return pipe


def run(pipe, task, out_dir, progress, cancelled):
    import numpy as np
    import soundfile as sf
    import torch
    if task["task"] == "speech":
        prompt, lyrics = f"{VOICE_ONLY} The voice: {task['voice']}", "[Spoken]\n" + task["lines"]
    else:
        prompt, lyrics = f"{task['caption']} No beat, no bass line, no vocals.", "[Instrumental]"
    progress("generating", 0.1)
    audio = pipe(prompt=prompt, lyrics=lyrics, audio_duration=float(task["seconds"]), generator=torch.Generator("cuda").manual_seed(task["seed"]), output="audios")[0]
    if cancelled():
        return [], {}
    a = audio.float().cpu().numpy() if torch.is_tensor(audio) else np.asarray(audio, dtype=np.float32)
    if a.ndim == 3:
        a = a[0]
    if a.ndim == 2 and a.shape[0] <= 2:
        a = a.T
    path = os.path.join(out_dir, "main.wav")
    sf.write(path, a, pipe.sampling_rate, subtype="FLOAT")
    return [out_file(path)], {"seed": task["seed"], "engineVersion": "MiniMax-Music3 (4-bit nf4)"}


if __name__ == "__main__":
    serve("minimax", load, {"speech": run, "atmos": run})
