# A Hybrid-SAG integrated browser: is it doable, and what would it give?

*Research note, 2026-10-12. Question from the user: "would a Hybrid-SAG integrated web browser be doable, and what would be the benefits." Claims are marked in the glassbox style: **ESTABLISHED** (sourced, URL in section 11), **DIRECTIONAL** (plausible, from reasoning or a single weak source), **NOT_ESTABLISHED** (could be wrong, needs a prototype). Web claims were read on 2026-10-12 unless noted. Several search snippets were secondary sources; where I could not reach a primary page I say so.*

---

## 1. Summary and verdict

**Yes, it is doable, and the cheap version is very cheap.** A browser with SAG built in does not need a browser. The first 80 % of the value (read `data-sag-id` identities and the declared surface, harvest geometry, act through the SAG seam, hand an AI agent an MCP tool set) fits in a **Manifest V3 extension plus a native-messaging bridge to the existing MCP server**. That is weeks of work for one person with AI help, not months, and it reuses `glassbox-kit` almost as is.

**A Chromium fork is not warranted now and probably not later.** The companies that forked or embedded Chromium for agent browsers (OpenAI for Atlas, Perplexity for Comet, Brave, Opera) did it for reasons SAG does not have: owning the whole product (tabs, sync, UI chrome), running a model on screenshots of the compositor, and isolating agent input events at the process level. SAG's thesis is the opposite: read declared structure instead of looking at pixels. That works at the DOM layer.

**The real novelty is not the browser, it is the page side.** Everything an agent browser does today has the same weak point: it must *infer* what a page element is. SAG is a **declared** answer, and there is now a real, shipping standard track (WebMCP, section 5) where pages declare tools to agents. SAG's distinct contribution on top of WebMCP is *identity of the UI itself plus geometry plus effects observed*, not just callable functions.

**Recommended path:**
1. **Stage 1 (2-4 weeks): extension + native-messaging bridge.** Prove "any page with a SAG surface is readable and actable from MCP, with consent."
2. **Stage 2 (optional, 4-8 weeks): Electron shell** only if the extension hits a wall (side-panel limits, `chrome.debugger` banner and enterprise policy, no control over the agent's input path).
3. **Stage 3 (fork): do not plan it.** Revisit only if a hard requirement appears that no layer above Chromium can meet.

**Biggest risk:** adoption. A declared surface helps only on pages that publish one. Today that is the user's own apps. The hybrid fallback (accessibility tree) is what makes the browser useful elsewhere, and it is also what every competitor already does, so there SAG offers no edge.

---

## 2. Definitions: what "Hybrid-SAG integrated browser" can mean

From the project docs (`docs/glassbox/README.md`, `contracts.md`; `SAG-synth/arch/sag-playwright.ngf.md`):

- **SAG** = Declare (stable ids `data-sag-id`, a declared surface JSON such as `/sag-surface.json`) x Locate (geometry harvested after layout, joined to ids) x Act (a seam, `window.__sag.find/open/act`, with three locks in development) x Trace (journeys, a collaborative report).
- **The core claim:** "A declaration cannot be wrong about a rect; it can only be silent." The join of identity and rect is the product.
- **Today:** Playwright drives Chromium *from outside*; the in-page seam sits behind dev locks; the surface is built per project.

"Hybrid" has **three meanings** that this note keeps separate:

| Meaning | What is combined | Why it matters |
|---|---|---|
| **H1: declared + inferred** | SAG surface where a page publishes one; accessibility tree (and, last, vision) where it does not | The browser is useful on the whole web, and the system always says which source an answer came from |
| **H2: UI layer + semantic layer** | The dev UI layer (ids, rects, journeys) and the deployed semantic layer (commands, safety classes, observed effects: `codex-aware`, "dispatch is not effect") | One protocol covers "where is the knob" and "what does turning it mean and did it happen" |
| **H3: human + agent** | The human sees the same highlights, ids and journey the agent uses (the "camera vs harvest" join, card section 5) | Trust: the person can watch the agent act in a visual language shared with them |

**Working definition used below:** an *integrated* browser is any browser surface where (a) SAG identity and surface reading is native (no test harness needed), (b) the browser exposes read/act/observe to an agent over MCP with consent, and (c) pages without SAG degrade to an inferred surface labelled as such. "Integrated" does not require a fork; the extension and shell variants count.

---

## 3. Implementation paths

### 3.1 Options table

| Path | What it is | Effort (solo, AI-assisted) | Maintenance | What SAG gets | What it cannot do |
|---|---|---|---|---|---|
| **A. Chromium fork** | Own build of Chromium with SAG in C++/Mojo | Months to first usable build; a build machine; very high | Permanent rebase on a fast upstream (see 3.2) | Anything: agent input path, compositor access, a native `/sag-surface.json` fetch, built-in UI | Nothing technical; the cost is the problem |
| **B1. Electron shell** | Node + Chromium bundled app | 4-8 weeks (DIRECTIONAL) | Follow Electron major releases; Chromium security fixes ride with them | Full control of main process, `webContents.debugger` (CDP), preload scripts, own UI chrome, MCP server in-process | Not a "real" browser (no extension store parity, no sync, you ship browser chrome yourself) |
| **B2. CEF** | Chromium Embedded Framework (C++) | Heavier than Electron (C++ bindings) | Track CEF branches | Similar to Electron, more embedding control | Smaller JS ecosystem; more native code |
| **B3. Tauri / WebView2** | System web view | Fast to start | Depends on OS webview version | Light | Differing engines per OS (Tauri on Linux uses WebKitGTK); CDP only on WebView2; poor fit for a Chromium-defined contract |
| **C. MV3 extension** | Content script + service worker + side panel + native messaging | **2-4 weeks** (DIRECTIONAL) | Chrome Web Store policy, MV3 API drift | Reads DOM ids, fetches surface (same-origin or via host permission), computes rects with `getBoundingClientRect`, injects the seam in a page world, side panel UI, optional `chrome.debugger` for CDP, native messaging to local MCP server | See 3.3 |
| **D. CDP / BiDi from outside** | Playwright / Chrome DevTools MCP today | Already done (`glassbox-kit`) | Low | Full geometry and act | Needs the browser launched under automation; not "your" everyday browser; no human-visible consent UI |
| **E. Page-side standard** | WebMCP (`document.modelContext`) | Adopt, do not build | Spec still moving | Pages declare tools natively; SAG can *emit* WebMCP tools from its surface | Declares functions, not UI identity/geometry/effects |

### 3.2 Chromium fork: what it really takes

- **Build.** ESTABLISHED (secondary): Chromium needs very powerful machines; "more than 5 hours on normal laptops" for a full build ([Omaha](https://omaha-consulting.com/how-to-fork-chromium)). The user's PC (Ryzen 7 5800XT, 15 GB RAM, no swap) is at the thin edge for a full Chromium build; the no-swap note in CLAUDE.md is a real hazard (a CPU memory load already froze this PC on 2026-10-12). DIRECTIONAL: source plus build output is on the order of 100+ GB of disk.
- **Rebase burden.** ESTABLISHED: downstream maintenance is hard "because of the speed upstream moves", and a plain git fork gives too many merge conflicts; Igalia recommends keeping the downstream small ([Igalia blog](https://blogs.igalia.com/dape/2025/02/04/maintaining-chromium-downstream-keeping-it-small/)). Brave's approach is a **patch set applied programmatically on a pinned Chromium tag** (`npm run sync`), with most code in separate files and an experimental semantic-patch tool, Plaster ([brave-core](https://p.codekk.com/detail/c++/brave/brave-core)). That is a full-time team's infrastructure.
- **What Atlas needed.** ESTABLISHED (secondary, OpenAI page itself returned HTTP 403 to my fetch): OpenAI built **OWL (OpenAI Web Layer)**, running the Chromium browsing process and the agent process as separate services over Mojo IPC with custom Swift/TypeScript bindings; the model receives composited screenshots including browser UI; agent-generated input events go straight to the renderer; agent sessions use isolated in-memory storage partitions ([ByteByteGo](https://blog.bytebytego.com/p/the-architecture-behind-atlas-openais), [OpenAI](https://openai.com/index/building-chatgpt-atlas), second-hand). Those needs (screenshot of whole window, process isolation of the agent, injected input) are the reasons to go below the extension layer. SAG needs none of them to start.
- **Others.** Perplexity Comet is described as an agentic browser (Brave reported its summarise-page flow feeds page text to the LLM without separating instructions, see section 6). Arc/Dia (The Browser Company), Opera Neon, Microsoft Edge Copilot Mode: I did not source their implementation details this session; all are Chromium-based to my knowledge (DIRECTIONAL). Gemini in Chrome is first-party inside Chrome.

**Verdict for A:** NOT recommended. Cost is real, ongoing, and buys capabilities SAG does not currently need.

### 3.3 The extension path in detail (recommended first)

What an MV3 extension has, ESTABLISHED unless noted:
- **Content scripts** in every page: read `[data-sag-id]`, compute rects, observe mutations, draw overlay highlights.
- **Main-world injection** to reach an in-page `window.__sag` seam (DIRECTIONAL: standard practice via `world: "MAIN"` scripting; confirm with a prototype).
- **Side panel API** for a persistent agent/report UI ([Chrome docs](https://developer.chrome.com/docs/extensions/)).
- **Native messaging** to a local host process over stdin/stdout, supported in MV3 without special restriction ([Chrome docs](https://developer.chrome.com/docs/extensions/mv3/nativeMessaging)). The host can be the existing `creation-studio` MCP server or a small relay. This gives the MCP bridge with no open network port, which fits the "loopback-only" rule.
- **`chrome.debugger`** gives direct CDP (arbitrary script eval, network interception), but ESTABLISHED: CDP "operates beneath the web platform's origin model", and from Chrome 155 enterprise policy can block `chrome.debugger.attach()` for restricted hosts or when screenshot capture is disabled ([Chrome blog, 2026-09-08](https://developer.chrome.com/blog/debugger-enterprise-policy-restrictions)). Use it only when the content-script path cannot do the job (cross-origin iframes, trusted input events).

What an extension **cannot** do (DIRECTIONAL, reasoned): control Chrome's own UI chrome; guarantee agent input is separated from page input at process level; run on `chrome://` pages and the web store; avoid Web Store review of broad host permissions; hide the "debugging this browser" banner when `chrome.debugger` is attached.

**Catch:** the Act seam today sits behind dev locks and uses "the same gesture path a hand uses". In an extension the seam must be a *content-script* function that dispatches the same events, plus consent state kept in the extension (not in the page, because the page is untrusted).

---

## 4. The detection question: where does a page's surface come from?

H1 needs a deterministic order of sources, each labelled in the answer:

1. **Declared SAG:** `/sag-surface.json` (well-known path proposed; the user's contract already uses `apps/web/public/sag-surface.json`) plus `data-sag-id` in the DOM. Origin bound: the surface is trusted only for its own origin.
2. **Declared WebMCP tools** (`document.modelContext`), if present (section 5).
3. **Inferred from the accessibility tree** (roles, names, states), labelled `inferred:ax`.
4. **Inferred from vision** (screenshot plus set-of-marks), labelled `inferred:vision`, last resort.

The answer record always carries `source: declared | webmcp | ax | vision`, so the agent and the human know how much to trust a target. This is the SAG honesty rule ("honest hedges are load-bearing") applied to the browser.

Needs a decision (open question 1): a SAG manifest is *not yet a standard*. `llms.txt` is a different thing (content hints for models, not a UI contract); I did not verify its current status (NOT_ESTABLISHED here).

---

## 5. Standards and built-in browser features: what is real in 2026

| Item | Status | Evidence |
|---|---|---|
| **WebMCP** (pages register tools for agents) | **Real, not final.** W3C Web Machine Learning Community Group Draft Community Group Report; Google and Microsoft editors; early preview in Chrome 146 Canary (Feb 2026, flag); origin trial Chrome 149-156 | ESTABLISHED, secondary: [mcpplayground, Aug 2026](https://mcpplaygroundonline.com/blog/what-is-webmcp.md), [VentureBeat](https://venturebeat.com/infrastructure/google-chrome-ships-webmcp-in-early-preview-turning-every-website-into-a), [eWeek](https://www.eweek.com/news/google-webmcp-chrome-ai-web-standard-preview/) |
| API name | Moved from `navigator.modelContext` to **`document.modelContext`** (Chrome 150 deprecated the old location; both ship during the trial). Many guides are out of date | ESTABLISHED, single source (mcpplayground); verify on the spec before coding |
| Declarative form attributes (`toolname`, `tooldescription`, ...) | Explainer only; "still a TODO" | ESTABLISHED, single source |
| WebMCP security hints | `readOnlyHint`, `untrustedContentHint`; `tools` Permissions Policy (default `self`); `exposedTo`; destructive actions behind human confirmation; tools run with the user's session privileges | ESTABLISHED, single source |
| **Chrome DevTools MCP** | Public preview 2025-09-23; lets coding agents run traces, inspect DOM, debug | ESTABLISHED: [Chrome blog](https://developer.chrome.com/blog/chrome-devtools-mcp?hl=en) |
| **Playwright MCP** | Accessibility-snapshot driven; every interactive element gets a `ref`; snapshot before click | ESTABLISHED (secondary community pages), e.g. [glama listing](https://glama.ai/mcp/servers/@SJMakin/even-better-playwright-mcp/blob/fc2b1d25fd5858f7790b29a6960958572d1df287/README.md) |
| **Gemini in Chrome agentic browsing** | Layered defence with a separate "User Alignment Critic" model isolated from untrusted content, origin-isolation extension, user confirmation for critical steps | ESTABLISHED: [Google blog](https://blog.google/security/architecting-security-for-agentic/), [9to5Google 2025-12-08](https://9to5google.com/2025/12/08/gemini-chrome-agentic-security/) |
| **Accessibility tree via CDP** (`Accessibility.getFullAXTree`) | Exists; basis of Playwright snapshots | DIRECTIONAL (known API; not re-verified this session) |
| **AOM** (Accessibility Object Model) | Parts shipped (ARIA reflection); the richer proposal is incomplete | NOT_ESTABLISHED here |
| **llms.txt** | Informal convention for content; not a UI contract | NOT_ESTABLISHED here |

**How SAG relates to WebMCP.** WebMCP lets a page say "here is a function `add_to_cart(item)`". SAG says "here is *the thing on screen* `ctl-041`, it is the cutoff knob, its range is X, it is drawn at this rect, and this act produced this observed effect". They are complementary (H2). A cheap, honest bridge: **the SAG surface can be auto-published as WebMCP tools** (each declared verb becomes a tool; SAG's safety class maps to `readOnlyHint`), so a SAG app is usable by *any* WebMCP-capable agent, while the SAG browser additionally gets geometry, journeys and effects. This is DIRECTIONAL and a good first experiment because it works in stock Chrome behind the flag.

---

## 6. Prior art: how agent browsers locate elements and where they fail

| System | Locates elements by | Known failure modes / evidence | What a declared surface would change |
|---|---|---|---|
| **ChatGPT Atlas** (OpenAI) | Composited screenshots to the model; agent input routed to renderer; isolated sessions | Indirect prompt injection (hidden text, HTML comments, nearly invisible image text) reported by security writers ([ppc.land](https://ppc.land/chatgpt-atlas-browser-raises-security-concerns/), [Omnius](https://www.omnius.so/blog/what-is-chatgpt-atlas)) | Vision still needed for undeclared pages; on declared pages the agent need not look |
| **Perplexity Comet** | Page text/DOM fed to LLM | Brave found "summarize this page" passes page content without separating user instructions from untrusted text; patched, Brave says still exploitable weeks later ([Decrypt](https://decrypt.co/336763/perplexity-comet-flaw-exposed-user-data-attackers-brave-reports?amp=1), [Simon Willison, 2025-08-25](https://simonwillison.net/2025/Aug/25/)) | Page text would be *data*; the verbs list is closed and separate from content |
| **Gemini in Chrome** | First-party; DOM/AX plus screenshots (DIRECTIONAL) | Guarded by a Critic model and user confirmations ([Google](https://blog.google/security/architecting-security-for-agentic/)) | A declared safety class gives the Critic deterministic input |
| **Playwright MCP** | Accessibility snapshot refs (`e5`), no vision | Refs are per-snapshot, not stable across renders; names may be missing or wrong | `data-sag-id` is stable across restyle by design |
| **Chrome DevTools MCP** | DOM, console, network, traces via CDP | Debugging focus, not a safe act contract | Journeys give the same breaks in a structured report |
| **Browser Use / Stagehand** | DOM/AX with LLM choosing; Stagehand caches "actions" | I did not source failure data this session | Cache keys become declared ids |
| **Dia, Opera Neon, Edge Copilot Mode** | Not sourced this session | Not sourced | Not assessable |

**Common failure modes (DIRECTIONAL, widely reported, consistent with the sources above):** wrong-element clicks when labels repeat; unlabeled icon buttons; canvas-drawn UIs (like a DAW) invisible to the AX tree; dynamic lists; and prompt injection. Canvas and custom-element UIs are exactly where Creation Studio lives, which is the user's best argument: an AX-tree agent cannot see "the cutoff knob" in a WebAudio instrument face unless the app declares it.

**What a declared surface fixes and what it does not.**
- Fixes: identity (which element), stability (survives redesign), meaning (what it is), range/units (valid values), hit-testability (rects with `interactiveRect`), and a closed verb list.
- Does not fix: a malicious site declaring a lying surface (it can say a button is "Cancel" and wire it to "Pay"). SAG's answer is **observed effects** and per-origin trust, not trusting the declaration (see 7).

---

## 7. Security

### 7.1 Threats for any browser that lets an agent act

1. **Indirect prompt injection** via page text, images, hidden DOM (ESTABLISHED, the primary threat named by Google's own write-up).
2. **Confused deputy:** agent acts with the user's logged-in sessions across origins.
3. **Lying declaration:** a hostile page publishes a SAG/WebMCP surface that mislabels actions.
4. **Exfiltration through allowed acts** (e.g. typing page-fed data into another origin's field).
5. **The bridge itself:** a local MCP server reachable by any local process or any web page (DNS rebinding / CSRF); CDP exposed on a port is full control of the browser.

### 7.2 How SAG's rules help (and where they stop)

| SAG rule | Defends against | Limit |
|---|---|---|
| **Act only through declared verbs; fail closed** | Free-form "click here" driven by injected text; unknown verbs are refused | Does not stop a *declared* dangerous verb |
| **Page content is data, never instructions**: surface JSON is parsed as data, strings are rendered inert | Injection through names/descriptions | The agent model can still be persuaded; needs a critic or a policy layer |
| **Three locks** (dev lock, consent, per-origin allow) | Stray calls from other pages or local processes | In production the locks must be a browser-owned UI, not a page-owned one; an extension can do this in the side panel |
| **Safety classes** (from `codex-aware`: e.g. `protected` + `human_approval`) | Destructive verbs run without a person | Classes come from the app, so they must come from a **trusted per-origin policy**, not a lying page; Codex Aware's own current vocabulary is seeded for one reference incident and fails closed otherwise |
| **"Dispatch is not effect"**: report observed effects, not "I clicked" | An agent believing it succeeded; also detects a verb that did something else | Needs an effect probe per verb; a page can still fake effects in its own DOM, so cross-check against a second signal (network, state) when stakes are high |
| **Origin pairing tokens** | Cross-origin and local-process abuse of the bridge | Token storage and rotation design is open |

### 7.3 Risks added by exposing act in a browser (be honest)

- An extension with broad host permissions is a high-value target, and the Web Store review is strict for such permissions (DIRECTIONAL).
- `chrome.debugger` is all-powerful and is increasingly policy-restricted in enterprises ([Chrome blog](https://developer.chrome.com/blog/debugger-enterprise-policy-restrictions)).
- Native messaging connects a browser extension to a local process: pin the extension id in the host manifest's `allowed_origins`, and keep the MCP server loopback-only with a token (matches the project rule).
- A shared "human+agent" overlay can itself be spoofed by the page unless drawn in a browser-owned layer (the extension's shadow DOM is still page-reachable in the DOM; the side panel is not). DIRECTIONAL.
- Defence in depth that competitors use and a solo project should copy cheaply: separate sessions for the agent (Atlas: isolated in-memory partitions), a rule that the agent may not touch more origins than the task names (Google), and a confirmation for any verb whose class is not `read`.

---

## 8. Benefits, concretely, versus Playwright-from-outside

| # | Benefit | vs today | Status |
|---|---|---|---|
| 1 | **Native geometry, no test harness.** `getBoundingClientRect` for every id in a content script; the "declared but never drawn / drawn at half touch size" gate runs in the user's own browser on any build, not just in CI | Today needs a launched Playwright run and a script (`sag-geometry.ts`) | ESTABLISHED as feasible (same DOM API Playwright uses); DIRECTIONAL as a UX gain |
| 2 | **Works on deployed sites that publish a surface.** Read `/sag-surface.json` on production, same join | Today the join is a dev/test thing | DIRECTIONAL; needs the well-known path decision |
| 3 | **Journeys and the collaborative report from any page**, one key to paste to the AI | Today the director runs inside the app only | DIRECTIONAL |
| 4 | **Shared human+agent visual language** (camera vs harvest join): the same id badges and rect highlights for both | Today agent sees JSON, human sees app | DIRECTIONAL; the spoofing note in 7.3 applies |
| 5 | **Accessibility synergy.** A declared surface can be audited against the AX tree: "declared control with no accessible name", "AX button with no id". SAG ids could feed `aria-label` suggestions | Not covered today | DIRECTIONAL; real value, small build |
| 6 | **Developer tooling: a DevTools panel showing declared vs drawn vs accessible.** `devtools_page` in an extension is a normal MV3 feature | Today a console script | DIRECTIONAL |
| 7 | **Agent safety floor.** Closed verb list, classes, observed effects, consent in browser UI | Today the bridge is dev-only and has "no spend verb" | ESTABLISHED as design; effectiveness NOT_ESTABLISHED until red-teamed |
| 8 | **Reuse for the user's apps.** Creation Studio's desk (`desk_find/open/act/surface/report` already exist as MCP tools) and SAG-synth would be drivable from the user's everyday browser, plus canvas-heavy UIs an AX agent cannot see | Today only via the dev bridge + Playwright | DIRECTIONAL, and the strongest personal case |
| 9 | **Interop dividend.** Emitting WebMCP tools from a SAG surface makes SAG apps usable by other agents for free | None | DIRECTIONAL |
| 10 | **A place for `codex-aware` ideas to land** (pairing tokens, "dispatch is not effect", receipts) in a client the user owns | `codex-aware` has its own web workspace and a ChatGPT App MCP | DIRECTIONAL |

**Honest limits.** (a) On the open web most pages declare nothing, so the browser is as good as Playwright MCP there, not better. (b) A self-declared surface is only as honest as the author. (c) Nothing here needs a browser fork. (d) SAG's thesis ("read instead of guess") is only as strong as the *declaring* app; for the user's own apps it is strong, for others it is a thin hybrid.

---

## 9. Staged plan

### Stage 0: decide the contract (days)
- Pick the well-known path (`/sag-surface.json`) and the one-line DOM signal (`<meta name="sag-surface" content="/sag-surface.json">`, optional) so detection is cheap.
- Decide that the browser trusts a surface only for its own origin and only with a user-approved per-origin policy.
- Decide the `source:` label vocabulary (section 4).

### Stage 1: extension + native messaging bridge (2-4 weeks, DIRECTIONAL)
Build, in this order, each step independently useful:
1. Content script: find `[data-sag-id]`, fetch the surface (same origin), run the existing pure geometry gate, draw an overlay. Reuse `glassbox-kit` `src/sag/*` and `scripts/geometry.ts` logic.
2. Side panel: shows declared vs drawn list, the director report, and per-origin consent toggles.
3. Native messaging host that relays to the MCP server (`desk_find/open/act/report` shapes; no new verbs).
4. Act through a content-script seam using the same gesture path (one undo step), with the three locks moved to the side panel.
5. **WebMCP emitter experiment:** register the declared verbs on `document.modelContext` behind the Chrome flag; verify the API name first.
6. H1 fallback: AX snapshot via `chrome.debugger` or a DOM-derived AX approximation, labelled `inferred:ax`. Keep vision out of Stage 1.
- **Exit test:** run the existing Creation Studio desk checks from the extension, in the user's real Chrome, against a copy of the data folder, with the "Browser checks" song only (project rule). Same results as Playwright, and one thing Playwright cannot do: act on a *deployed* page.

### Stage 2: Electron shell (4-8 weeks, only if triggered)
Triggers: side-panel/consent UI is too weak; `chrome.debugger` is blocked by policy; you need the agent in a separate session partition; you want your own tab bar for human+agent views. Electron gives the main process, preload scripts, `webContents.debugger`, session partitions (the same isolation idea as Atlas), and an in-process MCP server. Cost: you now ship a browser chrome and security updates (ESTABLISHED in principle: Electron links Chromium as a library, [Electron blog](https://electronjs.org/blog/electron-internals-building-chromium-as-a-library)).

### Stage 3: fork (do not plan)
Only if a requirement exists that no Stage 2 hook can meet, such as compositor-level human-agent overlay that pages cannot reach, or system-wide input separation. Budget: a build machine, a pinned Chromium tag, a Brave-style patch system, and an owner for rebases every Chromium release (Chrome ships roughly monthly majors, DIRECTIONAL).

### Prototype first (one weekend)
A 150-line MV3 extension that: loads on `localhost:5174`, lists every `[data-sag-id]` with its rect and `interactiveRect`, flags any id declared in `sag-surface.json` but not drawn, and shows it in a side panel. If this feels useful, everything else is plumbing. Second weekend: the native-messaging relay and one `desk_find` call from Claude Code through it.

---

## 10. Risks and open questions

**Risks**
- R1 Adoption: no site except the user's publishes a surface. Mitigation: WebMCP emitter, stay useful on own apps.
- R2 Standards drift: WebMCP renamed its API in 2026 and still has 100+ open issues (single-source claim). Mitigation: keep the emitter thin and behind an adapter.
- R3 Extension distribution and permissions: broad host access is slow to approve. Mitigation: load unpacked for personal use; do not publish early.
- R4 Security of the bridge (7.3). Mitigation: loopback, token, pinned extension id, no spend verb.
- R5 Scope creep into "build an AI browser", a market with OpenAI, Perplexity, Google, Microsoft and Opera. Mitigation: SAG's value is the declared contract and the join, not browser features.
- R6 Local resources: RAM and no swap; a Chromium fork build is a bad fit for this PC (STATED in CLAUDE.md: a CPU load froze it once).

**Open questions**
1. Is `/sag-surface.json` the right well-known name, and should it be proposed to the WebMCP community group as a complement (UI identity and geometry)? NOT_ESTABLISHED whether they would accept it.
2. Which trust model for a surface: per-origin allow-list, signed surfaces, or both?
3. Can an MV3 content script reproduce "the same gesture path as a hand" reliably, including trusted events for audio unlock (`isTrusted`)? This matters for a WebAudio app and needs a prototype (NOT_ESTABLISHED).
4. Does the AX fallback add value over Playwright MCP, or should the extension simply interoperate with it?
5. Should observed effects be a standard field in the act reply (`{dispatched, observed, mismatch}`) so other agents benefit?
6. What does Firefox/Safari support look like? (WebExtensions differ; WebMCP is Chrome/Edge-led.) Out of scope for Stage 1.
7. Legal/licence: shipped code stays permissive (project rule); Chromium is BSD-style, but bundled codecs have their own terms (DIRECTIONAL, not verified).

---

## 11. Sources (accessed 2026-10-12 via search snippets or fetch; "secondary" = not a primary document)

1. WebMCP status, API move to `document.modelContext`, origin trial 149-156, security hints (secondary, single source): https://mcpplaygroundonline.com/blog/what-is-webmcp.md
2. WebMCP early preview in Chrome 146 Canary (secondary): https://venturebeat.com/infrastructure/google-chrome-ships-webmcp-in-early-preview-turning-every-website-into-a ; https://www.eweek.com/news/google-webmcp-chrome-ai-web-standard-preview/
3. WebMCP explainers (secondary): https://zuplo.com/blog/2026/03/13/what-is-webmcp ; https://specification.website/spec/agent-readiness/webmcp/
4. OpenAI, "Building ChatGPT Atlas" (fetch returned HTTP 403; used via search snippet): https://openai.com/index/building-chatgpt-atlas
5. OWL architecture explainer (secondary): https://blog.bytebytego.com/p/the-architecture-behind-atlas-openais
6. Atlas security concerns (secondary): https://ppc.land/chatgpt-atlas-browser-raises-security-concerns/ ; https://www.omnius.so/blog/what-is-chatgpt-atlas
7. Comet / Brave indirect prompt injection: https://decrypt.co/336763/perplexity-comet-flaw-exposed-user-data-attackers-brave-reports?amp=1 ; https://simonwillison.net/2025/Aug/25/
8. Google, security for agentic browsing in Chrome (User Alignment Critic): https://blog.google/security/architecting-security-for-agentic/ ; https://9to5google.com/2025/12/08/gemini-chrome-agentic-security/ ; https://www.bleepingcomputer.com/news/security/google-chrome-adds-new-security-layer-for-gemini-ai-agentic-browsing
9. Chrome DevTools MCP announcement (2025-09-23): https://developer.chrome.com/blog/chrome-devtools-mcp?hl=en
10. Playwright MCP accessibility-snapshot behaviour (community pages): https://glama.ai/mcp/servers/@SJMakin/even-better-playwright-mcp/blob/fc2b1d25fd5858f7790b29a6960958572d1df287/README.md
11. `chrome.debugger` enterprise policy restrictions (published 2026-09-08): https://developer.chrome.com/blog/debugger-enterprise-policy-restrictions
12. Native messaging (Chrome docs): https://developer.chrome.com/docs/extensions/mv3/nativeMessaging
13. Chromium downstream maintenance (Igalia): https://blogs.igalia.com/dape/2025/02/04/maintaining-chromium-downstream-keeping-it-small/
14. How to fork Chromium (build time, secondary): https://omaha-consulting.com/how-to-fork-chromium
15. Brave patch-based rebase (brave-core overview, secondary): https://p.codekk.com/detail/c++/brave/brave-core
16. Electron as Chromium-as-library: https://electronjs.org/blog/electron-internals-building-chromium-as-a-library
17. Project documents read: `docs/glassbox/README.md`, `docs/glassbox/contracts.md`, `SAG-synth/arch/sag-playwright.ngf.md`, `codex-aware` README (shallow clone in the job tmp folder). `glassbox-kit` source was not re-read in depth; reuse claims for `src/sag/*` are DIRECTIONAL.

**Not researched this session (stated so nobody assumes otherwise):** Arc/Dia, Opera Neon and Edge Copilot Mode internals; Browser Use and Stagehand failure data; `llms.txt` and AOM status; Chrome release cadence; Chromium disk and RAM numbers for this PC.
