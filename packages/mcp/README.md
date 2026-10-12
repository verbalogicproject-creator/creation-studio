# @creation-studio/mcp

The `creation-studio` MCP server, used by Claude Code and Codex. One tool file per area, each registered by one line in `src/index.ts`.

| File | Tools |
|---|---|
| `index.ts` | Generation and library (`generate_music` needs `confirm`), songs (`create_song`, `apply_commands`, `validate_song`, `export_song`, versions, projects), `synth_live_*` through the bridge |
| `synth-tools.ts` | `command_schema`, `list_modules`, `module_spec`, versions, restore, branch, relink |
| `desk-tools.ts` | `desk_surface`, `desk_find`, `desk_open`, `desk_act`, `desk_report`: SAG through the dev bridge |
| `copilot-tools.ts` | `copilot_propose` (local free; cloud estimated and confirmed) |
| `listen-tools.ts`, `live-listen-tools.ts`, `fingerprint-tools.ts` | `listen_take`, `listen_diff`, `listen_region`, `listen_live`, `identify_audio` |
| `preset-tools.ts` | Sounds and module presets |

**Locks:** the desk and live tools need the server to run with `STUDIO_DEV_BRIDGE=1` and the user's "Allow agent control" switch. No bridge verb spends.

## May import

Workspace packages through their package names. It must never import from `apps/*` (`test/boundaries.test.ts` fails if it does). The bridge's verb list is `@creation-studio/synth/bridge`, shared with the server and the page.

## Tests

`npx vitest run packages/mcp`. The CLI (`packages/cli`) mirrors most tools as `studio` commands.
