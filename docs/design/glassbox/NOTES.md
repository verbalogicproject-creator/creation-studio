# Track SG designs: the grounded Copilot, the Glassbox window and the findings review

Interactive mockups in the desk's family: desk tokens and IBM Plex Sans (`apps/web/src/desk/desk.css`), desk window chrome, no new colours, no native selects, no middle dots. Open `copilot.html`, `graph.html` and `findings.html` in Chrome. Shared parts are in `glassbox.css` and `glassbox.js`. `findings-data.js` is generated from SG1's real drafts and their LABS lines; it is not the source of truth.

## The shared idea: one fact chip, five status shapes

- **The fact chip** is a graph node: module, parameter, port, command, finding or window. It is the same object in all three windows, and a click opens it in Glassbox. A bar on its left gives its type, in the cable colours: amber for modules, macro gold for parameters, modulator green for ports, song blue for commands, and paper for findings. A chip whose id does not resolve is struck through in the fault colour.
- **Status is a shape, so it reads without colour:**
  - ● established
  - ◐ directional
  - ○ not established
  - ⊘ refuted
  - ■ convention

## copilot.html: the grounded Copilot window (SG3 UI, SG-UI-c)

- **The bold element is the receipt tape.** The 7,900-token budget is one tape, split by what was packed: rules, song summary, modules, findings, command shapes and the request. The striped rest is the room left for the answer. Hovering a segment lights the chips it carried, and hovering a chip lights its segment.
- **"Grounded on" sits under the request.** Each proposed command lists its cites. The cites come from the commands' fields; the model writes none.
- **There are four outcomes,** each drawn differently:
  - **Proposal:** Apply N changes, or Discard.
  - **Clarify:** the model was not asked. Candidates are offered, and a click asks again with the candidate named.
  - **Nothing to do:** the reason in plain words, and a way to the thing that already exists.
  - **Withheld:** the proposal is struck through, with the reason citing the finding (LABS §71) and the parameter that doesn't exist.
- **Removed:** a confidence percentage. The gates are pass or fail, and a number would pretend otherwise.

## graph.html: the Glassbox window (SG-UI-a)

- **Search uses the Copilot's retrieval.** Each result shows its receipt: exact, text and one hop, plus its rank. An empty search says "absence is not a result".
- **The node page shows:**
  - id, source file, hash and summary;
  - a one-hop drawing, with neighbours in arcs by edge type, so it reads as groups and never as a hairball;
  - edges grouped by type, marked as incoming or outgoing.
- **Admitted edges are the default.** "With candidates" adds the name-only edges (confidence 0.6, dashed).
- **The integrity view** lists errors first, then warnings with their subjects.
- **Removed:** a force-directed whole-graph view. It looks impressive and answers nothing.

## findings.html: the admission review (SG-UI-b)

- **A list of drafts with the review beside it:**
  - the claim;
  - status as a five-way segment;
  - a "Checked here" latch (`verified_here`);
  - the "about" chips;
  - the real LABS excerpt, with the cited lines and the quote highlighted.
- **Actions:** Admit (A), Keep as candidate (J moves on), Reject (R). The Admitted tab is the user's review, and its "Send back to review" key returns a finding to candidate.
- **Removed:** inline editing of the claim. A wrong claim is rejected and redrafted, so the text keeps its provenance.

## What each reuses in the build

| Window | Reuses |
|---|---|
| All | Desk window registry (`registry.ts`), desk keys and segments, SAG ids on every control (`w:copilot`, `w:glassbox`, `w:findings`), director journeys for actions (a Copilot ask is a `command` journey: retrieve, gate, model, cite, validate) |
| Copilot | The existing Copilot window's ask and apply path (`copilot_propose`, one undo step); SG2's receipt and SG3's envelope as data |
| Glassbox | `surface-graph.json` loaded through the glassbox package (FTS and RRF in `packages/glassbox`); the cable colours from `desk.css` |
| Findings | `findings.json` read through a dev-only route; writes go through a coordinator-only CLI (`studio surface admit`), never from the page in production |
