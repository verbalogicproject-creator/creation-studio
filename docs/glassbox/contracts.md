# Glassbox contracts: the exact formats

*The formats that the layers in [`README.md`](README.md) agree on. Creation Studio's values are given as the worked example. A new project keeps the shapes and chooses its own names.*

## 1. Identity: `data-sag-id`

**Rules for every project:**
1. The id sits on the **interactive element itself** (the `<input>`, the `role="slider"` svg, the `<button>`, the `role="radiogroup"`), never on a wrapper. Geometry is only as honest as the element the id sits on.
2. **An id never encodes layout:** no position, no tab index, no "knob-3".
3. Ids are **append-only**. Never rename one; deprecate it instead. Here a parameter's name is also its plugin parameter ID.
4. Every drawn id must be known to the declared surface, or the geometry gate fails.

**Creation Studio's grammar** (`packages/plugin-ui/src/kit/sag.ts`, `sagIds`):

| Family | Pattern | Example |
|---|---|---|
| Parameter | `p:{addressKey}#{param}` | `p:channel:bass/instrument/inst#cutoff` |
| Mixer strip | `s:{owner}/{param}` (`volDb`, `pan`, `sendLevel/{bus}`, `mute`, `solo`) | `s:channel:bass/volDb` |
| Command | `c:{command}`, `c:face.{action}:{address}[#ref]`, `c:window.{action}:{type}[:ref]` | `c:window.ears` |
| Window | `w:{type}[:{ref}]` | `w:mixer`, `w:plugin:channel:bass/instrument/inst` |
| Browser item | `b:{section}:{id}` | `b:sounds:{soundId}` |
| Cable source | `src:{sourceAnchor}` | `src:source:macro:bass:m1` |

**SAG-synth's grammar:** opaque `ctl-NNN`, minted flat in `src/core/controls.ts`. See README §6 for when to choose which.

## 2. The declared surface (`sag-surface.json`)

- **It is generated** from the code's own registries (windows, commands, the module catalogue, face plates), never written by hand. It is committed.
- **It has no timestamps and no song instances.** Instances appear only as id **patterns** (`idPattern`), so the file changes only when the app changes.
- **It is drift-gated:** a test rebuilds it and compares it byte for byte. It is regenerated on purpose (`UPDATE_SAG_SURFACE=1`).

**The shape** (top-level keys), with Creation Studio's counts on 2026-10-12:

```jsonc
{
  "counts":   { "windows": 28, "commands": 46, "modules": 34, "parameters": 690 },
  "windows":  [{ "id": "w:ears", "idPattern": "w:ears", "type": "ears", "name": "Ears", "multi": false, "status": "built", "command": "c:window.ears" }],
  "commands": [{ "id": "c:window.ears", "name": "Ears", "words": ["Ears", "window ears"], "menu": "Windows", "keys": null }],
  "modules":  [{ "id": "acid", "name": "Acid", "category": "instrument",
                 "parameters": [{ "name": "accent", "label": "Accent", "words": ["…"], "idPattern": "p:{addressKey}#accent",
                                  "range": [0, 1], "default": 0.5, "step": 0.01, "unit": null, "choices": null,
                                  "cablable": true, "editable": true, "plates": [{ "id": "accent", "name": "Accent and Slide" }] }] }],
  "auxiliary": { "ears": "…", "glassbox": "…", "face": "…", "window": "…" },
  "families":  { "parameter": "p:{addressKey}#{param}", "strip": "s:{owner}/{param}", "…": "…" }
}
```

`words` are retrieval aliases: `find` ranks on them and **returns ties as candidates instead of guessing**.

## 3. A live row (the Locate layer)

What the page reports for each drawn id (`window.__sag.list()`; the geometry runner's input):

```ts
type SagRect = { x: number; y: number; width: number; height: number };
type SagRow = {
  id: string; window: string | null; name: string; value: string | null;
  drawn: boolean; visible: boolean;
  rect: SagRect;            // the element carrying the id
  interactiveRect: SagRect; // the largest interactive descendant: hit size is judged on this
};
```

**The geometry gate** (`desk/sag/geometry.ts`, pure) fails a row on any of:
- `unknown {id}`
- `zero size {id}`
- `off-screen {id}`
- `hit below 20px {id} (w×h)`

SAG-synth judges touch size against its `TOUCH_MIN` of 44 px instead (a phone instrument).

## 4. Journeys and the collaborative report (the Trace layer)

**The API** (`packages/director`, no dependencies, never throws):

```ts
const director = createDirector<Kind>({ maxJourneys: 200, timeoutMs: 3000 });
const id = director.begin(kind, title);
director.stage(id, name, ok /* true | false (the break) | null (information) */, detail?);
director.end(id, reason?);                 // a reason marks it broken; no end within timeoutMs = broken
director.event(kind, title, ok, detail?);  // a one-stage journey
director.registerState(name, () => value); // the app as it is now
```

**Rules:**
- The **first** `ok: false` is the break.
- A journey that never ends is broken, because a lost stage is a bug too.
- Every gesture is one journey, never one per mouse move.

**The report** (`collaborativeReport(director, { title })`). It is plain markdown, in this order:

```text
# {title} journey report
When: {ISO time}  Where: {optional}
Session: {s} s, {n} journeys kept, {b} broken

## State
{provider}: {JSON}
…

## Broken journeys ({up to 10})
✗ note C4 from keys  (broke at worklet)
   ✓ input            0 ms  computer keys
   ✓ router           1 ms
   ✓ track            1 ms  Bass (light, auto-armed)
   ✓ engine           2 ms
   ✓ transport        2 ms
   ✗ worklet        104 ms  not armed after 100 ms

## Last {N} journeys
…
```

Marks: `✓` ok, `✗` the break, `–` information; a journey still open shows `…`.

**Creation Studio's journey kinds and fixed stage names** (`docs/workers/briefs/journey-console.md`). The report and the window read these names, so they never change:

| Kind | Stages |
|---|---|
| `note` | input → router → track → engine → transport → worklet → output |
| `cc` | input → learn → gesture → commit |
| `gesture` | begin → set → commit (or cancel) → engine |
| `command` | apply → save |
| `cable` | source → target → legal → commit |
| `arm` | wanted → arm → worklet |
| `engine` | one stage with the reason |
| `record` | arm → count-in → notes → write |

**State providers:** `engine`, `live`, `midi`, `song`, `workspace`, `notices`.

## 5. The act seam (the Act layer)

- **Find before act.** `find(words)` returns ranked matches with tied candidates. The agent asks the user when they tie, and never picks one.
- **Act through the hand's path.** `act(id, action)`, where `action` is one of:
  - `click`;
  - `set` (a number);
  - `menu` (an item);
  - `press` / `release` (a key or a note, with velocity on a note press).

  A `set` runs begin → set → commit, so it is **one undo step and one journey**.
- **Open must observe.** `open(id)` succeeds only when the id is then found drawn (LABS §85).
- **A fixed verb list**, checked on both sides (`@creation-studio/synth/bridge`). No verb spends money or reaches off the device.
- **Three locks, in development:**
  1. off unless an environment flag is set (`STUDIO_DEV_BRIDGE=1`);
  2. the Origin/Host guard, plus loopback or a token;
  3. a switch the user turns on in the page.

  The page globals (`window.__sag`, `window.__director`) exist only with `?dev=1` or the bridge on.
- **In production** (the codex-aware pattern): semantic command ids only, each with a safety class and a confirmation policy. Pairing codes become scoped, revocable tokens. A directive is complete only when the client reports the effect it observed.

## 6. Exit codes (every runner)

| Code | Meaning |
|---|---|
| 0 | Clean: every gate passed |
| 1 | A gate failed. The JSON report says which rows and why |
| 2 | Nothing answered: no page, no server. **Never read as a pass** |

**Where the reports go:** `.sag/*.json` (git-ignored). A run worth keeping is copied to `docs/reviews/`, for example `keys-gate-run2.json`.

**Safety:**
- Runners accept only a loopback URL.
- They open a dedicated fixture ("Browser checks", whose id is in `~/pw/.check-song`) and never the user's own data.
