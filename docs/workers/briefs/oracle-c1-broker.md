# Task: the GPU broker (Oracle C1, lane A): one owner that runs local model helpers one at a time

You are an implementation worker on Creation Studio (a private web DAW + media studio). Infer the scope from this brief and
do the whole job without asking questions. Make reasonable assumptions; end with a finished edit or a named blocker plus one
targeted question. If you re-read or re-edit the same files without progress, or a command is denied, do not retry it: try one
other approach, then stop and report. Today is 2026-10-13. Claim only what you read in the repo; say "not found" otherwise.
Work only in `../cs-oracle-broker` (branch `codex/oracle-broker`). Codex cannot commit: leave the work uncommitted and list
the commits you would make, each subject ending with "Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"; never push.

## Read first
CLAUDE.md, HANDOFF.md, `docs/synth/plans/oracle-2026-10-13.md` (the whole plan; your part is "GPU service"),
`packages/gpu/src/protocol.ts` (the contract: you implement it, you never change it), `packages/synth/src/node/jobs.ts`
(the persisted job runner and its process-group kill: follow its patterns), `packages/core/src/local.ts` (the Copilot's local
model: the broker gates it later through `acquire("qwen")`).

## The task
Build `packages/gpu/src/{broker,proc,models,preflight,fake,jobs}.ts` and export them from `index.ts` (keep `idleBroker`).
- **models.ts:** the model table:

  | Model | Python | Script | Memory cap | Swap cap | Idle unload |
  |---|---|---|---|---|---|
  | `ace-turbo`, `ace-base` | `$STUDIO_AI_MUSIC/ace-step/.venv/bin/python` | `packages/gpu/python/ace_server.py` | 11G | 4G | 10 min |
  | `minimax` | `$STUDIO_AI_MUSIC/minimax/.venv/bin/python` | `minimax_server.py` | 11G | 4G | 3 min |
  | `demucs` | `$STUDIO_AI_MUSIC/demucs/.venv/bin/python` | `demucs_server.py` | 6G | none | 2 min |

  - Each entry also has a load timeout and a VRAM need (ACE 7 GB, MiniMax 11 GB, Demucs 2 GB).
  - `STUDIO_AI_MUSIC` defaults to `~/Desktop/codex/my_project/ai-music`.
  - A model whose Python is missing gives a job that fails with a plain message ("ACE-Step isn't installed: run ../ai-music/install.sh"), never a crash.
  - `qwen` is a client entry only. The coordinator writes the Python scripts; you never need them.
- **proc.ts:** start one helper.
  - Command: `systemd-run --user --scope -q -p MemoryMax=<cap> -p MemorySwapMax=<swap> -p CPUWeight=20 env OMP_NUM_THREADS=4 nice -n 10 <python> <script>`.
  - Run it detached in its own process group, with stdio piped.
  - Protocol events arrive on **fd 3** (spawn with `stdio: ["pipe", "pipe", "pipe", "pipe"]`). Stdout and stderr are logs only: keep the last 200 lines of each for error messages.
  - Parse each fd-3 line with `HelperEvent`. A malformed line is a helper error, not a crash.
  - `kill()` kills the whole group, as `jobs.ts` does.
  - Make the launcher injectable (a `spawn` function), so tests run `fake.ts` through plain `node` with no systemd-run.
- **fake.ts:** a Node script speaking the protocol on fd 3.
  - It answers `ready` after a configurable delay, then `progress`, then `done`, writing short sine WAVs into `outDir`. `stems` writes four files, with roles drums, bass, other and vocals.
  - It honours `cancel` and `quit`.
  - It can be told by env (`FAKE_GPU_FAIL`, `FAKE_GPU_HANG`) to fail or hang.
- **preflight.ts:** pure checks with injected probes.
  - `MemAvailable` from `/proc/meminfo` must be at least the model's cap minus its swap cap.
  - Free VRAM from `nvidia-smi --query-gpu=memory.free` must be at least the model's VRAM need.
  - Foreign GPU processes come from `nvidia-smi --query-compute-apps=pid,process_name`: anything that isn't the broker's child.
  - Each refusal is a plain reason string.
- **jobs.ts:** the persisted job store, `$STUDIO_DATA/gpu/jobs/<id>.json`, written atomically as `createJobRunner` does.
  - At start, `init()` marks queued and running jobs as failed ("The studio restarted").
  - Keep 200 finished jobs; prune older ones.
- **broker.ts:** `createBroker(options)` implements `GpuBroker` from `protocol.ts`.
  - **One process at a time.** Swapping models means `quit`, then a group kill after 2 s, then start the next model.
  - **Priorities and affinity.** Order is interactive, then refill, then prefetch. Queued jobs for the loaded model go first. A refill job of another model waits at most 90 s before it may swap; an interactive job swaps at once. Prefetch never starts a swap while any other model's job is queued.
  - **Idle unload.** Each model has an idle timer; leases (`lease(holder, model, ms)`) keep it loaded.
  - **Pause.** A `paused` flag holds every load. Persist it as `$STUDIO_DATA/gpu/paused`, so `studio gpu pause` survives a restart.
  - **Pid lock.** `$STUDIO_DATA/gpu/owner.lock` holds the pid. A live lock owned by another process refuses to start; a stale lock is taken over.
  - **acquire("qwen").** It waits until no music model is loaded or running, unloads the idle model, and resolves with a release function. While Qwen holds the GPU, music jobs wait with the reason "the Copilot's model holds the GPU".
  - **Cancel.** A queued job is dropped. A running job is sent `cancel`. If the helper doesn't finish within 2 s, the group is killed and the job is `cancelled`; the next job reloads the model.
  - **Status.** `status()` gives `GpuStatus`. `onJob` notifies every job change. Progress never goes backwards.
  - **Inject everything:** clock and timers, spawn, probes and the data dir.

## Rules
- Files you own: `packages/gpu/src/{broker,proc,models,preflight,fake,jobs}.ts`, `packages/gpu/src/index.ts` (export lines only), `packages/gpu/test/**`, `docs/workers/reports/oracle-c1-broker.md`.
- **The contract stays fixed.** Never `packages/gpu/src/protocol.ts`, `packages/gpu/package.json` or any other package. If the contract is missing something, stop and describe it.
- **No dependencies.** The package must not import any `@creation-studio/*` package (`test/boundaries.test.ts` checks this). Use node built-ins and zod.
- **Never use the GPU, never start a real model**, no browser, no network, no spend.
- **Quality:** follow existing patterns. No broad try/catch, no success-shaped fallbacks, no silent early returns, no `as any`.

## Gates
- `npm run typecheck`.
- `npx vitest run packages/gpu test/boundaries.test.ts`.
- Tests with the fake helper and a fake clock cover:
  - one model at a time;
  - affinity and the 90 s starvation limit;
  - idle unload and leases;
  - pause, including a restart;
  - preflight refusals;
  - the pid lock (live and stale);
  - cancel of a queued job, and cancel after the timeout ending in a kill;
  - restart marking running jobs failed;
  - the `acquire("qwen")` order;
  - a malformed helper line;
  - the missing-Python message.
- Never the whole suite, never `flock`, nothing left running (check that no fake helper process remains).

## Report
`docs/workers/reports/oracle-c1-broker.md`: Done or Blocked per part, the commits, files, gate numbers, anything unverified (real systemd-run and nvidia-smi are the coordinator's smoke test). Plain prose; cite `path:line`.
