// The DSP build's facts: the import check, the parameter and latency checks against the real code,
// the licence scan on small fake libraries, and every committed descriptor.json.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { assertImports, checkParameters, functionImports, IMPORT_ALLOW, LATENCY_PROBE, measureLatency, parameterList, staleAllowed, unlistedImports, type FaustMetaJson } from "../scripts/facts.ts";
import { effectiveLicence, FAUST_LGPL, loadFaustLibs, moduleLicence, OWN, rank, scanLibraryUse, STK } from "../scripts/licence.ts";
import { collectModules, classify } from "../../cli/src/licence-audit.ts";
import { wamDir } from "../../synth/src/node/faust.ts";

/** A wasm module that imports env.<name> as a function (f32, f32) -> f32, and nothing else. */
function wasmImporting(...names: string[]): Uint8Array {
  const enc = (s: string) => [s.length, ...[...s].map((c) => c.charCodeAt(0))];
  const entries = names.flatMap((n) => [...enc("env"), ...enc(n), 0x00, 0x00]);
  const importSection = [names.length, ...entries];
  return Uint8Array.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, 0x01, 0x07, 0x01, 0x60, 0x02, 0x7d, 0x7d, 0x01, 0x7d, 0x02, importSection.length, ...importSection]);
}

describe("import check", () => {
  it("reads the function imports from a compiled module", () => {
    expect(functionImports(wasmImporting("_tanf", "_expf"))).toEqual(["_expf", "_tanf"]);
  });

  it("passes an import that is on the allow-list", () => {
    const imports = functionImports(wasmImporting("_expf"));
    expect(unlistedImports("m", imports, { _expf: "init only" })).toEqual([]);
    expect(() => assertImports("m", imports, { _expf: "init only" })).not.toThrow();
  });

  it("fails on an unlisted import and names the module and the import", () => {
    const imports = functionImports(wasmImporting("_expf", "_powf"));
    expect(() => assertImports("kick", imports, { _expf: "init only" })).toThrow(/kick: .*"_powf"/);
    expect(() => assertImports("kick", imports, {})).toThrow(/"_expf"/);
    expect(unlistedImports("kick", imports, { _expf: "init only" })).toHaveLength(1);
  });

  it("reports allow-list entries the module no longer imports", () => {
    expect(staleAllowed(["_expf"], { _expf: "a", _tanf: "b" })).toEqual(["_tanf"]);
  });

  it("gives every allow-list entry a reason", () => {
    for (const [id, allow] of Object.entries(IMPORT_ALLOW)) for (const [name, why] of Object.entries(allow)) expect(why.length, `${id} ${name}`).toBeGreaterThan(10);
  });
});

// A library with a jos section (STK-4.3), a GRAME section (LGPL with the exception), a per-function
// declaration that overrides its section, and a "further contributions" section.
const FAKE = new Map<string, string>([
  ["stdfaust.lib", 'ma = library("maths.lib");\nre = library("reverbs.lib");\n'],
  ["maths.lib", "/************************************************************************\nFAUST library file, GRAME section\n\nEXCEPTION TO THE LGPL LICENSE : As a special exception, you may create a\n************************************************************************/\nSR = 48000;\nfoo(x) = x * SR;\n"],
  ["reverbs.lib", [
    'ma = library("maths.lib");',
    "/************************************************************************",
    "FAUST library file, jos section",
    "",
    "Except where noted otherwise, The Faust functions below in this",
    "section are Copyright (C) 2003-2017 by Julius O. Smith III",
    "and released under the",
    "(MIT-style) [STK-4.3](#stk-4.3-license) license.",
    "************************************************************************/",
    "//-----------------`(re.)plate`-----------------",
    "plate(x) = x : ma.foo;",
    "//-----------------`(re.)gplthing`-----------------",
    'declare gplthing license "GPL-3.0-only";',
    "gplthing(x) = x;",
    "// end jos section",
    "/************************************************************************",
    "FAUST library file, further contributions section",
    "",
    "released under LGPL, STK-4.3, MIT, BSD, or a similar FOSS license.",
    "************************************************************************/",
    "//-----------------`(re.)mystery`-----------------",
    "mystery(x) = x;",
  ].join("\n")],
]);

describe("licence scan on the real Faust libraries", () => {
  // The guard behind the build's GPL failure: an OTT or Squash written with compressors.lib's gain
  // functions must be caught. (The research of 2026-10-11 found them marked GPL-3.0-only.)
  it("rates compressors.lib's RMS and peak gains as GPL, so the build refuses them", () => {
    const libs = loadFaustLibs();
    const use = (fn: string) => moduleLicence(`import("stdfaust.lib");\nprocess = co.${fn}(4, -20, 0.01, 0.1);`, libs, [], []).licence;
    expect(rank(use("RMS_compression_gain_mono"))).toBeGreaterThanOrEqual(rank("GPL-3.0-only"));
    expect(rank(use("peak_compression_gain_mono"))).toBeGreaterThanOrEqual(rank("GPL-3.0-only"));
  });
});

describe("licence scan", () => {
  it("takes a function's licence from its section header, following calls into other libraries", () => {
    const { functions, declarations } = scanLibraryUse("process = re.plate;", FAKE);
    const byFn = Object.fromEntries(functions.map((f) => [f.fn, f.licence]));
    expect(byFn["re.plate"]).toBe(STK);
    expect(byFn["ma.foo"]).toBe(FAUST_LGPL);
    expect(byFn["maths::SR"]).toBe(FAUST_LGPL);
    expect(declarations.find((d) => d.licence === STK)!.quote).toMatch(/STK-4\.3/);
  });

  it("lets a function's own declaration win over its section", () => {
    const { functions } = scanLibraryUse("process = re.gplthing;", FAKE);
    expect(functions[0]!.licence).toBe("GPL-3.0-only");
    expect(functions[0]!.declaredAt).toMatch(/reverbs\.lib:\d+$/);
  });

  it("does not guess: an undeclared function in a further-contributions section is unknown", () => {
    const m = moduleLicence("process = re.mystery;", FAKE, [], []);
    expect(m.functions[0]!.licence).toBe("unknown");
    expect(m.licence).toBe("unknown");
  });

  it("ignores names in comments", () => {
    expect(scanLibraryUse("// re.gplthing\nprocess = _; /* re.mystery */", FAKE).functions).toEqual([]);
  });

  it("makes the module's licence the most restrictive part", () => {
    expect(moduleLicence("process = re.plate;", FAKE, [], []).licence).toBe(STK);
    expect(moduleLicence("process = ma.foo;", FAKE, [], []).licence).toBe(FAUST_LGPL);
    expect(moduleLicence("process = re.plate, re.gplthing;", FAKE, [], []).licence).toBe("GPL-3.0-only");
    expect(effectiveLicence([OWN, "unknown", STK])).toBe("unknown");
    expect(rank(OWN)).toBeLessThan(rank(FAUST_LGPL));
    expect(rank(FAUST_LGPL)).toBeLessThan(rank(STK));
    expect(rank(STK)).toBeLessThan(rank("GPL-3.0-only"));
  });

  it("counts a function copied into our .dsp under the licence of its source", () => {
    const m = moduleLicence("process = ma.foo;", FAKE, [{ fn: "re.plate", file: "reverbs.lib", note: "copied" }], []);
    expect(m.derived[0]!.licence).toBe(STK);
    expect(m.licence).toBe(STK);
  });
});

const ids = fs.readdirSync(wamDir).filter((d) => fs.existsSync(path.join(wamDir, d, "descriptor.json")));
const read = (id: string) => JSON.parse(fs.readFileSync(path.join(wamDir, id, "descriptor.json"), "utf8"));
const meta = (id: string): FaustMetaJson => JSON.parse(fs.readFileSync(path.join(wamDir, id, "dsp-meta.json"), "utf8"));
const wasm = (id: string) => fs.readFileSync(path.join(wamDir, id, read(id).sharedModule));

describe("committed descriptor.json", () => {
  it("covers every module", () => expect(ids.sort()).toEqual(["acid", "blend", "chorus", "comp", "crossover", "delay", "drumkit", "envfollow", "eq3", "flanger", "fm", "kick", "lfo", "limiter", "litesynth", "mix", "phaser", "proeq", "profilter", "psybass", "random", "room", "samplesynth", "shifter", "space", "utility", "vowel", "zita"]));

  for (const id of ids) {
    describe(id, () => {
      const d = read(id);

      (d.native ? it.skip : it)("lists the imports the compiled module really has, all allowed", () => {
        expect(d.imports).toEqual(functionImports(wasm(id)));
        expect(() => assertImports(id, d.imports)).not.toThrow();
        expect(staleAllowed(d.imports, IMPORT_ALLOW[id])).toEqual([]);
        for (const name of d.imports) expect(d.importsAllowed[name], name).toBe(IMPORT_ALLOW[id]![name]);
      });

      (d.native ? it.skip : it)("has a measured cost, a latency and a source hash", () => {
        expect(d.cpu.percentOfCore).toBeGreaterThan(0.05);
        expect(d.cpu.percentOfCore).toBeLessThan(25);
        expect(d.cpu.runs.length).toBeGreaterThanOrEqual(3);
        expect(d.cpu.per).toBe(d.isInstrument ? "voice" : "instance");
        expect(d.cpu.sampleRate).toBe(48000);
        expect(d.cpu.blockFrames).toBe(128);
        expect(d.cpu.seconds).toBeGreaterThanOrEqual(5);
        expect(d.cpu.device).toMatch(/Node \d+/);
        expect(d.cpu.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(d.cpu.method.length).toBeGreaterThan(30);
        expect(Number.isInteger(d.latency) && d.latency >= 0 && d.latency < 4096).toBe(true);
        expect(typeof d.latencyMethod).toBe("string");
        if (d.isInstrument) expect(d.onsetFrames).toBeGreaterThanOrEqual(0);
        expect(d.sourceHash).toMatch(/^[0-9a-f]{16}$/);
      });

      (d.native ? it.skip : it)("lists the parameters the compiled module exposes", () => {
        expect(d.parameters).toEqual(JSON.parse(JSON.stringify(parameterList(meta(id)))));
        expect(d.parameters.length).toBeGreaterThanOrEqual(1);
        for (const p of d.parameters) {
          expect(p.address).toMatch(/^\/\w+\/\w+$/);
          expect(p.min, p.address).toBeLessThanOrEqual(p.default);
          expect(p.default, p.address).toBeLessThanOrEqual(p.max);
          expect(["lin", "log"]).toContain(p.curve);
        }
        // Read back from the real code: defaults after init, and writes.
        expect(checkParameters(wasm(id), meta(id))).toEqual([]);
      });

      (d.native ? it.skip : it)("has the latency the code shows", () => {
        const probe = LATENCY_PROBE[id];
        const first = measureLatency(wasm(id), meta(id), d.isInstrument, probe?.params);
        expect(first).toBeGreaterThanOrEqual(0);
        if (d.isInstrument || probe?.wetOnly) expect(d.latency).toBe(0);
        if (d.isInstrument) expect(d.onsetFrames).toBe(first);
        else if (!probe?.wetOnly) expect(d.latency).toBe(first);
      });

      (d.native ? it.skip : it)("records its licence, the effective one, with the evidence", () => {
        const l = d.licenceDetail;
        expect(d.licence).toBe(l.licence);
        expect(l.licence).toBe(effectiveLicence([l.own.licence, ...l.functions.map((f: { licence: string }) => f.licence), ...l.derived.map((f: { licence: string }) => f.licence)]));
        expect(l.functions.length).toBeGreaterThan(0);
        expect(l.declarations.length).toBeGreaterThan(0);
        // `unknown` is allowed (it is honest) but must be explained by a note.
        if (l.licence === "unknown") expect(l.notes.length).toBeGreaterThan(0);
      });
    });
  }

  it("names the licence of re.zita_rev1_stereo from the library's own declaration", () => {
    const z = read("zita").licenceDetail;
    const fn = z.functions.find((f: { fn: string }) => f.fn === "re.zita_rev1_stereo");
    expect(fn.licence).toBe(STK);
    expect(fn.file).toBe("reverbs.lib");
    expect(z.declarations.find((x: { at: string }) => x.at === fn.declaredAt).quote).toMatch(/MIT-style\) \[STK-4\.3\]/);
    expect(read("zita").licence).toBe(STK);
  });

  it("is read by `studio licence-audit` under the field name it expects", () => {
    const items = collectModules(path.resolve(wamDir, "../../../.."));
    expect(items.map((i) => i.name).sort()).toEqual(["acid", "blend", "chorus", "comp", "crossover", "delay", "drumkit", "envfollow", "eq3", "flanger", "fm", "kick", "lfo", "limiter", "litesynth", "mix", "phaser", "proeq", "profilter", "psybass", "random", "room", "samplesynth", "shifter", "space", "utility", "vowel", "zita"]);
    for (const i of items) {
      expect(i.licence, i.name).toBe(read(i.name).licence);
      expect(classify(i.licence)).not.toBe("gpl");
    }
  });
});
