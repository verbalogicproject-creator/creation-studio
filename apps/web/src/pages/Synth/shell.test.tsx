// Markup checks for the Synth tab's shell, rendered on the server side of react-dom (no browser):
// the unsupported screen, the header, the transport bar, the navigation, the first-run state, the
// Rack rows, the empty views and the Dev panel. They prove the shell renders without throwing and
// carries the ids and ARIA the design asks for; what it looks like is checked in a real browser.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { BASS_DB, KICK_DB } from "./template.ts";
import { DevContent } from "./parts/DevPanel.tsx";
import { EmptyView } from "./parts/EmptyView.tsx";
import { RackView } from "./parts/RackView.tsx";
import { StartAudioView } from "./parts/StartAudio.tsx";
import { LostKey } from "./parts/TransportBar.tsx";
import { VIEWS } from "./parts/ViewNav.tsx";

type G = Record<string, unknown>;
const g = globalThis as unknown as G;
const STUBS = { crossOriginIsolated: true, AudioContext: class {}, AudioWorkletNode: class {}, Worker: class {} };
const saved: G = {};
function pretendBrowser(on: boolean) {
  for (const [k, v] of Object.entries(STUBS)) {
    if (on) {
      saved[k] = Object.getOwnPropertyDescriptor(globalThis, k);
      Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
    } else if (saved[k] !== undefined) Object.defineProperty(globalThis, k, saved[k] as PropertyDescriptor);
    else delete g[k];
  }
}

const html = (node: React.ReactElement) => renderToStaticMarkup(node);
const ctls = (markup: string) => [...markup.matchAll(/data-ctl="([^"]+)"/g)].map((m) => m[1]!);
function tagOf(markup: string, ctl: string): string {
  const at = markup.indexOf(`data-ctl="${ctl}"`);
  if (at < 0) throw new Error(`no element with data-ctl="${ctl}"`);
  return markup.slice(markup.lastIndexOf("<", at), markup.indexOf(">", at) + 1);
}

let Synth: (props: { onBack: () => void }) => React.ReactElement;
beforeAll(async () => {
  Synth = (await import("./index.tsx")).default as typeof Synth;
}, 60_000); // the whole Synth page is transformed on first import: slow on a busy phone
afterEach(() => pretendBrowser(false));

describe("a browser that can't run the engine", () => {
  it("gets one screen that says what is missing, and keeps the back key", () => {
    pretendBrowser(false);
    const m = html(<Synth onBack={() => undefined} />);
    expect(m).toContain('data-ctl="view.unsupported"');
    expect(m).toContain('role="alert"');
    expect(m).toContain("not cross-origin isolated");
    expect(m).toContain("studio server");
    expect(m).toContain('data-ctl="unsupported.isolation"');
    expect(tagOf(m, "header.back")).toContain('aria-label="Back to Fractal Creation Studio"');
    expect(m).not.toContain('data-ctl="transport.play"');
    expect(m).not.toContain('data-ctl="nav.rack"');
  });
});

describe("the shell", () => {
  const shell = () => {
    pretendBrowser(true);
    return html(<Synth onBack={() => undefined} />);
  };

  it("has a header with the back key, project name on tape, undo, redo, the revision badge and the dev key", () => {
    const m = shell();
    const back = tagOf(m, "header.back");
    expect(back).toContain('aria-label="Back to Fractal Creation Studio"');
    expect(m).toMatch(/data-ctl="header\.back"[^>]*>(?:<svg.*?<\/svg>)?<span class="cs-key__label">Studio<\/span>/);
    expect(tagOf(m, "header.title")).toContain("cs-tape");
    expect(m).toContain("Psy Roll");
    expect(tagOf(m, "header.undo")).toContain("disabled");
    expect(tagOf(m, "header.redo")).toContain("disabled");
    expect(tagOf(m, "header.undo")).toContain('aria-label="Undo"');
    expect(tagOf(m, "header.redo")).toContain('aria-label="Redo"');
    expect(m).toContain("unsaved · r0");
    expect(tagOf(m, "header.dev")).toContain('aria-label="Developer panel"');
  });

  it("has the transport bar: position, tempo, CPU, Play, Stop, Record (disabled), Loop and Panic (never disabled)", () => {
    const m = shell();
    expect(m).toContain("001:1:00");
    expect(m).toContain("145.0");
    expect(tagOf(m, "transport.tempo")).toContain("Tempo 145.0 BPM");
    expect(m).toContain('data-ctl="transport.cpu"');
    expect(m).toContain("Render load unavailable. Start audio to measure it.");
    expect(tagOf(m, "transport.play")).toContain('aria-pressed="false"');
    expect(tagOf(m, "transport.play")).toContain('aria-label="Play"');
    expect(tagOf(m, "transport.stop")).toContain('aria-label="Stop"');
    const rec = tagOf(m, "transport.record");
    expect(rec).toContain("disabled");
    expect(rec).toContain("Note recording is available on the desk");
    expect(tagOf(m, "transport.loop")).toContain('aria-pressed="true"');
    const panic = tagOf(m, "transport.panic");
    expect(panic).toContain("cs-key--danger");
    expect(panic).not.toContain("disabled");
    expect(panic).toContain('aria-label="Panic: stop all sound"');
    // No dropouts yet, so no Lost key.
    expect(m).not.toContain('data-ctl="transport.lost"');
  });

  it("has the view navigation with eight views and Sing, the Rack current", () => {
    const m = shell();
    expect(VIEWS.map((v) => v.id)).toEqual(["rack", "playlist", "mixer", "fx", "roll", "drums", "patch", "mod"]);
    expect(VIEWS.find((v) => v.id === "mod")!.label).toBe("Macros");
    for (const v of VIEWS) expect(m).toContain(`data-ctl="nav.${v.id}"`);
    expect(tagOf(m, "nav.rack")).toContain('aria-current="page"');
    expect(tagOf(m, "nav.playlist")).not.toContain("aria-current");
    expect(tagOf(m, "nav.sing")).toContain('aria-label="Sing an idea"');
    expect(m).toContain('aria-label="Synth views"');
  });

  it("opens on the first-run state before the audio has started, not the Rack", () => {
    const m = shell();
    expect(m).toContain('data-ctl="view.start"');
    expect(m).toContain("Tap to start audio");
    expect(m).toContain('data-ctl="start.audio"');
    expect(m).toContain('data-ctl="start.silent"');
    expect(m).not.toContain('data-ctl="view.rack"');
  });

  it("gives every control one unique id", () => {
    const ids = ctls(shell());
    expect(ids.length).toBeGreaterThan(15);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("the first-run state", () => {
  const view = (over: Partial<Parameters<typeof StartAudioView>[0]>) =>
    html(<StartAudioView status="off" issue={undefined} title="Psy Roll" revision={0} onStart={() => undefined} onSilent={() => undefined} {...over} />);

  it("says Tap to start audio and offers the big key", () => {
    const m = view({});
    expect(m).toContain("Tap to start audio");
    expect(m).toContain("Chrome keeps sound off until you tap once");
    expect(tagOf(m, "start.audio")).not.toContain("disabled");
    expect(m).toContain('aria-busy="false"');
  });

  it("shows that it is loading while the engine starts", () => {
    const m = view({ status: "starting" });
    expect(m).toContain("Starting the sound engine");
    expect(m).toContain('role="progressbar"');
    expect(m).toContain('aria-busy="true"');
    expect(tagOf(m, "start.audio")).toContain("disabled");
  });

  it("names the problem and the fix when it fails, and lets you try again", () => {
    const m = view({ status: "error", issue: { title: "The sound engine files did not load", fix: "Check that the studio server is running, then reload.", detail: "Failed to fetch" } });
    expect(tagOf(m, "start.error")).toContain('role="alert"');
    expect(m).toContain("The sound engine files did not load.");
    expect(m).toContain("Check that the studio server is running");
    expect(m).toContain("Failed to fetch");
    expect(m).toContain("The sound didn&#x27;t start");
    expect(tagOf(m, "start.audio")).not.toContain("disabled");
  });
});

describe("the Lost key", () => {
  it("is absent with no new dropouts, and amber with a count and a spoken label when there are some", () => {
    expect(html(<LostKey lost={0} onAck={() => undefined} />)).toBe("");
    const one = html(<LostKey lost={1} onAck={() => undefined} />);
    expect(tagOf(one, "transport.lost")).toContain("cs-key--amber");
    expect(tagOf(one, "transport.lost")).toContain("Audio dropped out 1 time. Tap to acknowledge.");
    const many = html(<LostKey lost={12} onAck={() => undefined} />);
    expect(many).toContain("Lost ×12");
    expect(many).toContain("Audio dropped out 12 times.");
  });
});

describe("the Rack", () => {
  it("has a row per channel: cap, name, Mute, Solo and a volume fader and a key that opens the panel", () => {
    const m = html(<RackView />);
    expect(m).toContain('data-ctl="view.rack"');
    expect(m).toContain("Channel rack");
    for (const id of ["kick", "bass"]) {
      expect(m).toContain(`data-ctl="channel.${id}"`);
      expect(tagOf(m, `channel.${id}.mute`)).toContain('aria-pressed="false"');
      expect(tagOf(m, `channel.${id}.solo`)).toContain('aria-pressed="false"');
      expect(tagOf(m, `channel.${id}.volume`)).toContain('role="slider"');
    }
    expect(tagOf(m, "channel.kick.mute")).toContain('aria-label="Mute Kick"');
    expect(tagOf(m, "channel.bass.solo")).toContain('aria-label="Solo Bass"');
    expect(tagOf(m, "channel.bass.volume")).toContain(`aria-valuetext="−${Math.abs(BASS_DB).toFixed(1)} dB"`);
    expect(tagOf(m, "channel.kick.volume")).toContain(`aria-valuetext="−${Math.abs(KICK_DB).toFixed(1)} dB"`);
    // The cutoff knob moved into the Psy Bass panel; each row has a key that opens its panel.
    expect(m).not.toContain('data-ctl="channel.bass.cutoff"');
    expect(tagOf(m, "channel.bass.open")).toContain("Open the Psy Bass panel of Bass");
    expect(tagOf(m, "channel.kick.open")).toContain("<button");
    expect(m).toContain('data-ctl="rack.budget"');
    expect(m).toContain("Psy Bass");
    expect(m).toContain("cs-cap-red");
    expect(m).toContain("cs-cap-yellow");
  });
});

describe("the views that aren't built yet", () => {
  it("each say in a sentence what will be there, with one key back to the Rack", () => {
    for (const id of ["patch"] as const) {
      const m = html(<EmptyView id={id} onRack={() => undefined} />);
      expect(m).toContain(`data-ctl="view.${id}"`);
      expect(m).toContain("will");
      expect(m).toContain("not built yet");
      expect(tagOf(m, `view.${id}.rack`)).toContain("<button");
    }
  });
});

describe("the Dev panel", () => {
  it("lists the engine, the buffer, the song, the errors, the command log and the control bench", () => {
    const m = html(<DevContent />);
    for (const id of ["dev.status", "dev.state", "dev.underruns", "dev.stall", "dev.buffered", "dev.ahead", "dev.floor", "dev.position", "dev.revision", "dev.undo", "dev.redo", "dev.errors"]) {
      expect(m).toContain(`data-ctl="${id}"`);
    }
    expect(m).toContain("Command log");
    expect(m).toContain("No edits yet.");
    expect(m).toContain("Control bench");
    expect(m).toContain('data-ctl="bench.knob.md"');
    expect(m).toContain('data-ctl="bench.fader.meter"');
    // Fields the transport doesn't report yet show an em dash, not a made-up number.
    expect(m).toMatch(/data-ctl="dev\.buffered">—</);
    expect(m).toMatch(/data-ctl="dev\.floor">—</);
  });
});
