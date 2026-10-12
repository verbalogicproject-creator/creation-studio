# Task: DK3 lane M: the CLI and MCP catch up with the Synth (command schema, versions, module catalogue, export, media)

You are an implementation worker on Creation Studio, a private media studio with a `studio` CLI (`packages/cli`, commander) and an MCP server (`packages/mcp`, `@modelcontextprotocol/sdk` `registerTool` with zod input schemas).
Do the whole job without asking questions. **Never stop the whole lane for one gap:** build everything else, leave the missing piece out, and list it in the report.
Work only in `../cs-dk3-m`, a local clone on branch `codex/dk3-m`. Codex cannot commit: leave the work uncommitted and list the commits you would make (one per part, each ending with "Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"). Never push. Other lanes work in the web app; you touch only the files listed below.

## Read only this

- `packages/mcp/src/index.ts`. Copy its tool style: `registerTool(name, {description, inputSchema}, handler)` with `text()`/`json()`, a lazy `await import("@creation-studio/synth/node")`, and "Free." at the end of a description that spends nothing.
- `packages/cli/src/index.ts`, lines 258–300 (the `song` commands and `out()`).
- The functions you call. All exist, are exported from `@creation-studio/synth/node` or `@creation-studio/synth`, and must not be changed:
  - `listVersions(id): {revision, at, label}[]`, `saveVersion(song, label)`, `restoreVersion(id, revision): Song` (a new song), `branchSong(id, revision, title?, requireVersion?)`, `getSong(id)` (`packages/synth/src/node/store.ts:142-190`);
  - `exportSong(song, ExportOptions)` (`node/export.ts:26-110`, the CLI's `song export` shows the call);
  - `missingProjectMedia(id): string[]`, `relinkSong(id, from, to): Song` (`node/projectio.ts:169-195`);
  - `wamDir` (`node/faust.ts:15`), where each module is a folder `<id>/descriptor.json`; and `moduleSpec(id, json): ModuleSpec`, `portsOf`, `cablableParams` (`packages/synth/src/schema/spec.ts:56-190`);
  - `Command`, the zod union of every song command (`packages/synth/src/commands.ts:58`), and `RoutingCommand` (`packages/synth/src/routing.ts:24-60`, with a one-line doc comment per command). `zod-to-json-schema` (`zodToJsonSchema`) is a dependency of `packages/synth`.

## The task

**M1. Commands an agent can discover.**
- New `packages/synth/src/node/agent.ts`, exported from `node/index.ts`:
  - `commandSchema()` returns the JSON schema of `Command` (cached);
  - `commandCatalog()` returns one line per command op, with its doc comment where the source has one. Use a hand-written table next to the code for the routing and domain ops; a test checks it covers every `op` literal in the union.
- MCP `command_schema` (optional `op` narrows the result to one command) and CLI `studio song commands [op]`.
- Rewrite the `apply_commands` description so it names the routing commands (add_insert, add_branch, set_params, set_key, add_send, set_output, set_pad_output, …) and points to `command_schema`.

**M2. Versions.**
- MCP: `song_versions {id}`, `save_version {id, label}`, `restore_version {id, revision}` (returns the new song's id), `branch_song {id, revision, title?}`.
- CLI: `studio song versions <id>`, `version <id> <label>`, `restore <id> <revision>`, `branch <id> <revision> [--title]`.

**M3. The module catalogue.**
- `agent.ts`: `listModules()` gives id, name, category, version and licence; `moduleInfo(id)` gives the parameters (name, min, max, default, unit, caps), the ports and the cablable parameters. Both read the descriptors under `wamDir` through `moduleSpec`.
- MCP `list_modules {category?}` and `module_spec {id}`; CLI `studio modules [id]`.

**M4. Export and media.**
- MCP `export_song {id, wav?, mp3?, stems?, midi?, fromBar?, toBar?, tailSeconds?}`, synchronous like the CLI (free: local rendering).
- MCP `missing_media {id}` and `relink_media {id, from, to}`; CLI `studio song missing <id>`, `relink <id> <from> <to>`.
- Server render jobs (status and cancel) stay in the web server; don't reach into them from the MCP.

**Placement:**
- New MCP tools go in a new `packages/mcp/src/synth-tools.ts` (a `registerSynthTools(server, helpers)` called by one line in `index.ts`).
- New CLI commands go in `packages/cli/src/song-tools.ts` (a `registerSongTools(songCommand, program, out)`), wired by one line.
- Another lane (AL0) will add its own file the same way.

**Tests** (`packages/synth/test/agent.test.ts` plus the packages' existing test style):
- the catalogue covers every op;
- `commandSchema()` validates a real routing command and rejects a made-up op;
- `listModules()` returns all 24 modules;
- `moduleInfo("comp")` has a key port;
- versions save, list, restore and branch on a throwaway `STUDIO_DATA` (see `apps/server/test/journal.test.ts` lines 1–4 for the setup);
- the MCP and CLI registrations: every new tool name is registered once.

## Files you own

- New: `packages/synth/src/node/agent.ts`, `packages/mcp/src/synth-tools.ts`, `packages/cli/src/song-tools.ts`, and their tests.
- Edit: `packages/synth/src/node/index.ts` (one export line), `packages/mcp/src/index.ts` (the registration line and the `apply_commands` description), `packages/cli/src/index.ts` (the registration line), and `README.md` (its CLI and MCP sections).
- Nothing in `apps/**`, `packages/synth/src/schema/**`, `commands.ts`, `routing.ts` or `validate.ts`.

## Rules and gates

- Follow `docs/workers/rules.txt`. Nothing here spends money; never add a generation call.
- Gates:
  - typecheck while you work: `npx tsc -p packages/synth --noEmit` or `npm run typecheck`;
  - the focused tests: `npx vitest run packages/synth/test/agent.test.ts packages/mcp packages/cli apps/server/test/journal.test.ts`;
  - `npm run typecheck` and `npm run build` once at the end.
- Never the whole suite, never `flock`, no browser.

## Report

- M1–M4: Done, Blocked (the reason and one question) or Cancelled.
- The commits you would make.
- The files.
- The gate results with numbers.
- Cite `path:line`.
