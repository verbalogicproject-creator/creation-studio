"""Demucs helper (htdemucs_ft, MIT): splits a file into drums, bass, other, vocals, or vocals + no_vocals.
Run by the broker with ../ai-music/demucs/.venv/bin/python; the model stays loaded between jobs."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from studio_gpu import out_file, serve  # noqa: E402

MODEL = "htdemucs_ft"


def load():
    import demucs.api
    return demucs.api.Separator(model=MODEL, device="cuda", progress=False)


def stems(sep, task, out_dir, progress, cancelled):
    import demucs.api
    progress("separating", 0.05)
    _, separated = sep.separate_audio_file(task["src"])
    if cancelled():
        return [], {}
    progress("writing", 0.9)
    files = []
    if task.get("two") == "vocals":
        rest = sum(v for k, v in separated.items() if k != "vocals")
        parts = {"vocals": separated["vocals"], "no_vocals": rest}
    else:
        parts = {k: separated[k] for k in ("drums", "bass", "other", "vocals")}
    for role, wav in parts.items():
        path = os.path.join(out_dir, f"{role}.wav")
        demucs.api.save_audio(wav, path, samplerate=sep.samplerate, as_float=True, bits_per_sample=32, clip="none")
        files.append(out_file(path, role))
    return files, {"engineVersion": f"demucs {demucs.__version__} {MODEL}"}


if __name__ == "__main__":
    serve("demucs", load, {"stems": stems})
