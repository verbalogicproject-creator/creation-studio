# Task: L1 and L2, the local model in the studio, and the Copilot (plain words to song edits), Sol `high`, clone `../cs-copilot`

You are an implementation worker on Creation Studio, a private psytrance DAW.
- **Where:** work only in `../cs-copilot` (branch `codex/copilot`).
- **Commits:** Codex can't commit: list the commits you would make ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"). Never push.
- **Gaps:** never stop for one gap.

## Read only this

- `docs/reviews/how-it-works-2026-10-11.md` §7.12, the L track: the machine, the rules, steps L1 and L2.
- **The local model:** Qwen3.5-9B on llama.cpp, an OpenAI-compatible server at `http://127.0.0.1:8080` (`/health`, `/v1/chat/completions`), started by the user (`~/Desktop/codex/my_project/ai-llm/scripts/serve-qwen.sh iq4`). It is **often not running**: everything must work, hidden and saying why, when it is down. Its JSON constraint: the request's `response_format: { type: "json_schema", json_schema: { schema } }` (llama.cpp turns it into a grammar). 8k context.
- **What the model may produce:** `packages/synth/src/node/agent.ts`, `commandSchema(op?)` and `commandCatalog()` (the JSON schema of song commands, from lane M). Use a focused subset for the Copilot: the routing commands (`add_insert`, `remove_insert`, `move_insert`, `add_branch`, `set_params`, `set_bypass`, `set_key`, `add_bus`, `add_send`, `set_send`, `set_output`, `set_pad_output`, `apply_preset`) and cable rows (`add` on `connections`). A focused schema fits 8k and constrains better.
- **What the model sees of the song:** a compact summary, with `inspect.ts` as the model: channels with their instrument and inserts (ids and module names), buses, the master, and the cables. `listModules()` / `moduleInfo(id)` give the modules and their parameter names and ranges.
- **The ledger:** `packages/core/src/ledger.ts` (log calls at $0 with provider "local").
- **The Origin guard and routes:** `apps/server/src/app.ts`, `origin-guard.ts` (every `/api/*` route sits behind it; the browser never calls port 8080 directly).
- **The desk:** `apps/web/src/desk/` (`bodies.ts` `registerBody`, `registry.ts`, `StatusBar.tsx`); the song store (`synthStore.getState().edit(label, commands)`, one undo step).

## The task

**L1, the local provider:**
- `packages/core/src/local.ts`: `localHealth()` and `localChat({ messages, schema?, maxTokens, temperature })`, with a timeout, a clear error when the server is down, and the base URL from `STUDIO_LOCAL_LLM` (default `http://127.0.0.1:8080`). It writes ledger rows at $0.
- Server routes: `GET /api/local/health` and `POST /api/local/chat` (JSON in and out). Neither can spend, and the POST is guarded like every other `/api/*` route.
- A status-bar lamp in the desk: "Local model" (on, off, busy). A click says how to start it (the script path), in plain words.

**L2, the Copilot:**
- `packages/synth/src/node/copilot.ts`, pure apart from the injected chat call: `propose(song, request, chat) → { commands, explanation } | { problem }`.
  - It builds the system prompt (the song summary, the module catalogue cut down to what the request likely needs, the focused command schema, three or four worked examples) and calls the model with the schema.
  - It parses the reply and **validates it against the song** (`applyCommands` on a copy, or the validator).
  - **On a refusal:** one repair round, giving the error back to the model; then give up in words.
- Route: `POST /api/songs/:id/copilot { request, baseRevision }` → the proposal. It never applies.
- **The desk:** a "Copilot" window (registry type `copilot`, a single window, with a command `window.copilot` in the Windows menu; add the registry entry and the command, and register the body in a new `apps/web/src/desk/windows/copilot.tsx`):
  - a text field ("Put a phaser on the acid and sidechain the pad from the kick");
  - Propose;
  - the proposal as a readable list (each command in words: "Add Pro Filter to Acid, after Delay");
  - **Apply**, which is one undo step through the store, and **Discard**;
  - a history of this session's requests.
  - When the local model is down, it says so and how to start it.
- **MCP and CLI:** `copilot_propose {id, request}` (MCP) and `studio song copilot <id> "<request>" [--apply]` (CLI; `--apply` applies the proposal as one envelope). New files beside `packages/mcp/src/synth-tools.ts` and `packages/cli/src/song-tools.ts`, registered by one line each.

**Tests (no real model):**
- the provider against a fake fetch: health, a timeout, down;
- the Copilot with a scripted chat function: a valid proposal is returned; an invalid one triggers one repair round, then a problem in words;
- the schema subset accepts each routing command and rejects a made-up op;
- the summary stays under a size budget for the 36-song test fixtures, if available, else `psyTemplate()`;
- the desk window renders (`react-dom/server`), and `bodies.test.ts` stays green.

## Files you own

- `packages/core/src/local.ts` and its export;
- `packages/synth/src/node/copilot.ts` and its export;
- new `apps/server/src/local.ts` with one mount line in `app.ts`;
- `apps/web/src/desk/windows/copilot.tsx`, `apps/web/src/desk/copilot/**`, the registry entry and command, and the `StatusBar.tsx` lamp;
- the MCP and CLI tool files with their registration lines;
- tests;
- a README section.

## Gates

- `npm run typecheck`, `npx tsc -p apps/web --noEmit`, and the focused tests (`npx vitest run packages/core packages/synth/test/copilot* apps/server/test/local* apps/web/src/desk packages/mcp packages/cli`).
- `npm run build` at the end.
- Never the whole suite, never `flock`, no browser. Never call a paid API.
- Follow `docs/workers/rules.txt`.

## Report

- L1 and L2: Done, Blocked (the reason and one question) or Cancelled.
- The commits.
- The files.
- The gates.
- The exact system prompt and schema subset, pasted.
- The Chrome checks, including "with the model running" (the coordinator starts it).
