# Glassbox workflow: bringing it into a new project

*A recipe in five steps, each small enough for one session. Every step ends with a gate that can fail. Do the steps in order: each one builds on the one before. The method and the reasons are in [`README.md`](README.md); the exact formats are in [`contracts.md`](contracts.md). The copyable code is in `~/Desktop/codex/my_project/glassbox-kit/`.*

**When to start:** on day one. The user's experience across every project: introducing SAG and the dev console early gives a large productivity jump, and it is easy to underestimate because, once it exists, it is always there.

---

## Step 0: decide the modules and their jacks (an hour, on paper)

Before any tool, draw the app as a modular synth (README §5):
- the modules (packages or components with one job each);
- their jacks (what each one exposes);
- the cables (who calls whom);
- the one bus that everyone reads and writes through. Creation Studio's bus is the song plus command envelopes. A form app's bus might be its store plus actions.

**Gate:** a boundaries test like Creation Studio's `test/boundaries.test.ts`, which is copyable. It needs no dependency. It fails when:
- a module imports another's internals;
- a lower layer imports a higher one;
- two modules form a loop.

Start it strict. A project that already exists starts it as a **ratchet**: the allow-lists hold today's violations and only shrink.

## Step 1: Declare (identity and surface)

1. **Choose the id grammar** (contracts §1). If the domain has stable names (parameters, commands, routes), use meaningful ids such as `p:{address}#{param}`. Otherwise mint opaque `ctl-NNN`. **Never encode layout.**
2. **Put `data-sag-id` on the interactive element** of every control: in the shared control kit, so every screen gets it for free.
3. **Generate the declared surface** (`sag-surface.json`) from the app's own registries: windows or routes, commands, controls with range, unit and words. Commit it.
4. **Gate:** a drift test that rebuilds the surface and compares it byte for byte. Regenerate only on purpose (`UPDATE_SAG_SURFACE=1`).

**Kit:** `glassbox-kit/src/sag/ids.ts` (the mint helper), `surface.ts` (the builder interface), `drift.ts` (the drift check).

## Step 2: Trace (the director and three journeys)

1. **Copy the director** (`glassbox-kit/src/director/`, from `packages/director`). It has no dependencies.
2. **Pick the three paths that break most**, and give each a journey with fixed stage names. For an audio app that is the note path, a knob gesture and a save. For a form app it is submit, validate and persist.
3. **Each part on the path reports its stage:** `ok` true, false (the break) or null (information).
4. **Register state providers:** what the app looks like now.
5. **Add the console:** a lamp with the broken count, and a **Report** key that copies `collaborativeReport()`. In development, expose `window.__director` behind `?dev=1`.
6. **Gate:**
   - a unit test per journey that a mocked fault breaks at the right stage;
   - a test that the report includes every provider.

**The habit it creates:** when something is wrong, the first move, by the user or by the AI, is **"press Report and paste it"**. Asking for the report comes before any reading of code.

## Step 3: Locate (the geometry harvest)

1. **A runner script** opens the real running app in Playwright (loopback only, on a fixture document, never the user's data).
2. It reads every `[data-sag-id]` (`rect` and `interactiveRect`) and joins the rows to the declared surface.
3. **A pure gate function** (copy `glassbox-kit/src/gates/geometry.ts`) fails on:
   - an unknown id;
   - zero size;
   - off-screen;
   - a hit box below the project's minimum (44 px on touch, 20 px on a desktop).
4. **Exit codes:** 0 clean, 1 failed, 2 nothing answered. Write the report to `.sag/geometry.json`.
5. **Count the gestures** (added 2026-10-16): the harness `~/pw/lib/glassbox.mjs` has a gesture counter (`gesture`, `click`, `press`, `gestures`, `resetGestures`). A journey that scripts a user task reports how many gestures it took, so a redesign is measured, not felt. `~/pw/desk-gestures.mjs` counts three Creation Studio journeys: add Kick + Psy Bass (2), draw 4 notes (5), arrange 16 bars (18 the Wave 1 way, 10 with time ranges).
6. **Gate:** prove the gate can fail. Shrink one control on purpose and watch the runner exit 1.

**Shared harness:** `~/pw/lib/glassbox.mjs` provides the loopback check, the fixture, waiting for `__sag`, the exit codes and the JSON output, so a new runner is about 30 lines.

## Step 4: Act (the seam, behind locks)

1. `window.__sag = { list, find, open, act }`:
   - `find` ranks on the declared `words` and returns ties as candidates;
   - `act` goes through the **same gesture path a hand uses**, so it is one undo step and one journey;
   - `open` must observe the id drawn before it says yes.
2. **A fixed verb list**, checked on the server and again in the page. No verb spends money or reaches off the device.
3. **Three locks:** an environment flag, an Origin guard, and a switch the user turns on in the page.
4. **Expose it over MCP** (`desk_find`, `desk_open`, `desk_act`, `desk_report`) and the CLI, so any AI agent can use it.
5. **Gate:**
   - the keys gate: play every key of every instrument and judge each journey (Creation Studio: 545 keys);
   - the faces check: no control is clipped.

**For a deployed app**, do not ship this layer. Ship the semantic one instead (the codex-aware pattern, contracts §5): declared commands with safety classes, real auth, and effects observed by the client.

## Step 5: Reason (the surface graph and a cited assistant)

1. **Build a deterministic graph** (`packages/glassbox`: strict declare, integrity, canonical dump, FTS, rank fusion), with no model and no clock. Its nodes are the declared surface, the module specs, the commands and the project's findings log with their status.
2. **Retrieval returns receipts:** path, hash, scores, and the edge that brought each result in.
3. **The assistant's answers pass two gates:**
   - the evidence gate (no evidence, no answer);
   - the citation gate (it can cite only ids that were in its context).
4. **Evaluation stays NOT_ESTABLISHED** until there are 20 or more queries written by a person, not drafted by the AI.

---

## The session prompt for a fresh AI

Paste this at the start of a session, or keep it in the project's `CLAUDE.md`:

> This project is glassbox: it declares itself, so read instead of guessing.
> 1. Read the declared surface (`sag-surface.json`, or `desk_surface`) before naming any control. Find before you act: if `find` returns tied candidates, ask; never pick.
> 2. Act only through the seam (`desk_act`), never with CSS selectors or pixel clicks.
> 3. When something is wrong, ask for the journey report first (`desk_report`, or the user presses Report). The first ✗ is where to look.
> 4. A claim about the UI needs a gate result (geometry, keys, faces), not a reading of the code.
> 5. Respect the module boundaries: reach a module through its jacks (its package name and `exports`). The boundaries test will fail otherwise.
> 6. Hedges are load-bearing: say NOT_ESTABLISHED when a claim has no gate or evidence behind it.

## A checklist per step

| Step | Done when |
|---|---|
| 0 | The boundaries test runs in `npm test` |
| 1 | Every control has an id; the surface is committed; the drift test fails on a change |
| 2 | Three journeys; the Report key; tests that a fault breaks at the right stage |
| 3 | The runner exits 0; a deliberately shrunk control makes it exit 1 |
| 4 | The agent can find, open and act through MCP; the locks are tested; the keys or flows gate passes |
| 5 | The assistant's answers carry receipts; uncited answers are withheld; the eval says what it cannot establish |
