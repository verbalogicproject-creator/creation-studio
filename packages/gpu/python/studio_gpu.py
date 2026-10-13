"""The shared loop of a GPU helper (Oracle C1; contract: packages/gpu/src/protocol.ts).

Requests arrive as JSON lines on stdin; events leave as JSON lines on fd 3 (the broker opens it as a fourth pipe).
Torch and diffusers print freely, so stdout is pointed at stderr before the model loads: fd 3 carries only protocol.
A helper module calls serve(model, load, handlers): `load()` returns the loaded state once; `handlers[task](state, task,
out_dir, progress, cancelled)` returns (files, meta). `cancelled()` turns true when the broker cancels the running job;
handlers check it between stages (the broker kills the process if a cancel isn't honoured within 2 s).
"""
import json
import os
import queue
import sys
import threading
import time
import traceback

_proto = os.fdopen(3, "w", buffering=1)
os.dup2(2, 1)  # anything printed to stdout from here on goes to stderr
sys.stdout = sys.stderr


def emit(event: dict) -> None:
    _proto.write(json.dumps(event) + "\n")
    _proto.flush()


def wav_info(path: str) -> tuple[float, int]:
    import soundfile as sf
    info = sf.info(path)
    return info.frames / info.samplerate, info.samplerate


def out_file(path: str, role: str = "main") -> dict:
    seconds, rate = wav_info(path)
    return {"path": path, "role": role, "seconds": round(seconds, 4), "sampleRate": rate}


def peak_vram_mb() -> float | None:
    try:
        import torch
        return round(torch.cuda.max_memory_allocated() / 2**20, 1) if torch.cuda.is_available() else None
    except Exception:  # noqa: BLE001 - only a report field
        return None


def serve(model: str, load, handlers: dict) -> None:
    requests: "queue.Queue[dict | None]" = queue.Queue()
    cancelled_ids: set[str] = set()

    def reader() -> None:
        for line in sys.stdin:
            line = line.strip()
            if not line:
                continue
            try:
                msg = json.loads(line)
            except json.JSONDecodeError:
                emit({"event": "error", "message": "The helper received a malformed request line."})
                continue
            if msg.get("op") == "cancel":
                cancelled_ids.add(msg.get("id", ""))
            elif msg.get("op") == "ping":
                emit({"event": "pong"})
            else:
                requests.put(msg)
        requests.put(None)  # stdin closed: the broker is gone

    threading.Thread(target=reader, daemon=True).start()
    started = time.time()
    try:
        state = load()
    except Exception as error:  # noqa: BLE001 - reported to the broker, then exit
        emit({"event": "error", "message": f"{model} failed to load: {error}"[:2000]})
        traceback.print_exc()
        sys.exit(1)
    emit({"event": "ready", "model": model, "loadSeconds": round(time.time() - started, 2), **({"vramMb": v} if (v := peak_vram_mb()) is not None else {})})

    while True:
        msg = requests.get()
        if msg is None or msg.get("op") == "quit":
            return
        if msg.get("op") != "run":
            continue
        job_id, task, out_dir = msg["id"], msg["task"], msg["outDir"]
        handler = handlers.get(task.get("task"))
        if handler is None:
            emit({"event": "error", "id": job_id, "message": f"{model} can't run the task {task.get('task')}."})
            continue
        os.makedirs(out_dir, exist_ok=True)
        t0 = time.time()
        try:
            files, meta = handler(state, task, out_dir,
                                  lambda stage, frac: emit({"event": "progress", "id": job_id, "stage": stage[:64], "frac": max(0.0, min(1.0, frac))}),
                                  lambda: job_id in cancelled_ids)
            if job_id in cancelled_ids:
                emit({"event": "error", "id": job_id, "message": "Cancelled."})
                continue
            meta = {"gpuSeconds": round(time.time() - t0, 3), **meta}
            if (v := peak_vram_mb()) is not None:
                meta.setdefault("peakVramMb", v)
            emit({"event": "done", "id": job_id, "files": files, "meta": meta})
        except Exception as error:  # noqa: BLE001 - one job's failure is reported; the helper stays up
            traceback.print_exc()
            emit({"event": "error", "id": job_id, "message": f"{error}"[:2000]})
