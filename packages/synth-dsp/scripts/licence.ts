// Licence of a Faust module: our own .dsp plus every Faust library function it uses.
//
// Faust's libraries declare licences in two ways, and this reads both from the library sources that
// ship inside @grame/faustwasm (libfaust-wasm.data), the same text the compiler reads:
//   1. per function:  declare <fn> license "LicenseRef-STK-4.3";   (or "licence")
//   2. per section:   a header comment such as "FAUST library file, jos section ... released under the
//                     (MIT-style) STK-4.3 license", which covers the definitions below it until the
//                     next header. A file with no section headers has one header at the top.
// A function's declaration wins over its section's. A "further contributions" section does not name
// one licence for all its functions, so a function there without its own declaration is "unknown".
// Nothing is guessed: what cannot be found is reported "unknown" and the module's licence becomes
// "unknown" with it.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

export const STK = "LicenseRef-STK-4.3";
export const FAUST_LGPL = "LicenseRef-LGPL-2.1-or-later-with-Faust-exception";
export const OWN = "LicenseRef-Creation-Studio-Original";

/**
 * How restrictive a licence is for the COMPILED module we ship, least first. The Faust LGPL sections
 * carry an exception that frees code compiled with the Faust compiler ("you are free to choose a
 * commercial or closed source license"), so they cost nothing; STK-4.3 is MIT-style and asks that
 * the notice stays; plain LGPL, unknown, GPL and AGPL are worse in that order.
 */
const RANK: Record<string, number> = { [OWN]: 0, MIT: 0, "BSD-3-Clause": 0, [FAUST_LGPL]: 1, [STK]: 2, "LGPL-2.1-or-later": 3, "LGPL-3.0-only": 3, unknown: 4, "GPL-3.0-only": 5, "GPL-3.0": 5, "AGPL-3.0-only": 6 };
export const rank = (licence: string): number => RANK[licence] ?? (/AGPL/i.test(licence) ? 6 : /GPL/i.test(licence) && !/LGPL/i.test(licence) ? 5 : 4);

/** The most restrictive of the licences (see RANK); "unknown" if the list is empty. */
export function effectiveLicence(licences: string[]): string {
  return licences.reduce((worst, l) => (rank(l) > rank(worst) ? l : worst), licences[0] ?? "unknown");
}

// ---------- the library sources ----------

/** The Faust library files (name to text) that ship inside @grame/faustwasm. */
export function loadFaustLibs(): Map<string, string> {
  const dir = path.join(path.dirname(createRequire(import.meta.url).resolve("@grame/faustwasm/package.json")), "libfaust-wasm");
  const js = fs.readFileSync(path.join(dir, "libfaust-wasm.js"), "utf8");
  const meta = /"?files"?:\s*(\[[^\]]*\])/.exec(js); // an object literal: {files:[{filename:"/usr/share/faust/x.lib",start:0,end:9},...]}
  if (!meta) throw new Error("Could not find the file table in libfaust-wasm.js; the faustwasm package changed its layout.");
  const files = JSON.parse(meta[1]!.replace(/([{,])"?(\w+)"?:/g, '$1"$2":')) as { filename: string; start: number; end: number }[];
  const data = fs.readFileSync(path.join(dir, "libfaust-wasm.data"));
  return new Map(files.filter((f) => f.filename.endsWith(".lib")).map((f) => [path.basename(f.filename), data.subarray(f.start, f.end).toString("utf8")]));
}

// ---------- reading one library file ----------

type Header = { line: number; name: string; licence: string; quote: string; endLine: number; inferredFrom?: number };
type LibIndex = {
  file: string;
  lines: string[];
  prefixes: Map<string, string>;
  defs: Map<string, { line: number; end: number }>;
  declared: Map<string, { line: number; licence: string; quote: string }>;
  headers: Header[];
  /** `declare license "...";` for the whole file. */
  fileLicence?: { line: number; licence: string; quote: string };
};

const DEF = /^([A-Za-z_]\w*)\s*(\([^)]*\))?\s*=(?!=)/;
const LIBRARY = /^(\w+)\s*=\s*library\("([^"]+)"\)/;
const DECLARE = /^declare\s+(\w+)\s+licen[cs]e\s+"([^"]+)"/;
const HEADER = /FAUST library file,?\s*(.*?)\s*section/i;

/** The licence a header block states, and the line that says it. */
function headerLicence(name: string, block: string[], firstLine: number): { licence: string; quote: string } {
  const at = (re: RegExp) => { const i = block.findIndex((l) => re.test(l)); return i < 0 ? undefined : { i, line: block[i]! }; };
  if (/further contributions/i.test(name)) return { licence: "unknown", quote: "the section says only: released under LGPL, STK-4.3, MIT, BSD, or a similar FOSS license (declared per function)" };
  const stk = at(/STK-4\.3/);
  if (stk && /released under the/i.test(block.slice(Math.max(0, stk.i - 2), stk.i + 1).join(" "))) {
    const from = Math.max(0, stk.i - 2);
    return { licence: STK, quote: `lines ${firstLine + from}-${firstLine + stk.i}: ${block.slice(from, stk.i + 1).join(" ").replace(/\s+/g, " ").trim()}` };
  }
  const exc = at(/EXCEPTION TO THE LGPL LICENSE/);
  if (exc) return { licence: FAUST_LGPL, quote: `line ${firstLine + exc.i}: ${exc.line.trim()} (GNU LGPL 2.1 or later, with the Faust compiled-code exception)` };
  return { licence: "unknown", quote: "no licence statement found in the header" };
}

function indexLib(file: string, text: string): LibIndex {
  const lines = text.split("\n");
  const idx: LibIndex = { file, lines, prefixes: new Map(), defs: new Map(), declared: new Map(), headers: [] };
  const starts: number[] = [];
  lines.forEach((raw, i) => {
    const n = i + 1;
    let m = LIBRARY.exec(raw);
    if (m) { idx.prefixes.set(m[1]!, m[2]!); return; }
    const whole = /^declare\s+licen[cs]e\s+"([^"]+)"/.exec(raw);
    if (whole) { idx.fileLicence = { line: n, licence: whole[1]!, quote: raw.trim() }; return; }
    m = DECLARE.exec(raw) as RegExpExecArray | null;
    if (m) { idx.declared.set(m[1]!, { line: n, licence: m[2]!, quote: raw.trim() }); return; }
    m = DEF.exec(raw) as RegExpExecArray | null;
    if (m && !/^\/\//.test(raw)) { idx.defs.set(m[1]!, { line: n, end: n }); starts.push(n); return; }
    const h = /^FAUST library file/.test(raw) ? HEADER.exec(raw) : null;
    if (h) {
      const end = lines.findIndex((l, j) => j > i && /\*{8,}\//.test(l));
      const block = lines.slice(i, end < 0 ? i + 40 : end + 1);
      const { licence, quote } = headerLicence(h[1]!, block, n);
      idx.headers.push({ line: n, name: h[1]!, licence, quote, endLine: end < 0 ? n + 40 : end + 1 });
    }
  });
  // A definition runs to the line before the next definition, declare or banner comment.
  const banner = (l: string) => /^\/\/[-=]{5,}/.test(l) || /^\/\/#{5,}/.test(l) || /^declare\s/.test(l);
  for (const [name, d] of idx.defs) {
    let end = d.line;
    for (let j = d.line; j < lines.length; j++) {
      const l = lines[j]!;
      if (DEF.test(l) && !/^\s/.test(l) && !LIBRARY.test(l)) break;
      if (banner(l)) break;
      end = j + 1;
    }
    idx.defs.set(name, { line: d.line, end });
  }
  // "GRAME section 2" states no licence of its own. It is the same file's second GRAME section, so it
  // takes the licence the first one states, and the result is marked as inferred (never silent).
  for (const h of idx.headers) {
    if (h.licence !== "unknown" || /further contributions/i.test(h.name)) continue;
    const head = h.name.split(/\s+/)[0]!.toLowerCase();
    const first = idx.headers.find((o) => o.line < h.line && o.licence !== "unknown" && !o.inferredFrom && o.name.split(/\s+/)[0]!.toLowerCase() === head);
    if (first) { h.licence = first.licence; h.inferredFrom = first.line; h.quote = `no licence text of its own; inferred from the file's first "${first.name}" section at line ${first.line}: ${first.quote}`; }
  }
  // A file with no section header at all has its licence in the first block comment.
  if (idx.headers.length === 0) {
    const open = lines.findIndex((l) => /^\/\*{8,}/.test(l));
    const close = open < 0 ? -1 : lines.findIndex((l, j) => j > open && /\*{8,}\//.test(l));
    if (open >= 0 && close > open) {
      const { licence, quote } = headerLicence("file", lines.slice(open, close + 1), open + 1);
      idx.headers.push({ line: open + 1, name: "file header", licence, quote, endLine: close + 1 });
    }
  }
  return idx;
}

const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/.*$/gm, "");

// ---------- the scan ----------

export type FunctionLicence = {
  /** "re.zita_rev1_stereo" */
  fn: string;
  file: string;
  line: number;
  licence: string;
  /** Where the licence was declared: a `declare` line or a section header, with file and lines. */
  declaredAt: string;
};
export type Declaration = { at: string; licence: string; quote: string };

/**
 * Every library function a .dsp uses, directly or through other library functions, with its licence.
 * `dsp` is the source text; a call is `prefix.name` where the prefix comes from stdfaust.lib.
 */
export function scanLibraryUse(dsp: string, libs: Map<string, string>): { functions: FunctionLicence[]; declarations: Declaration[] } {
  const cache = new Map<string, LibIndex>();
  const lib = (file: string): LibIndex | undefined => {
    let i = cache.get(file);
    if (!i && libs.has(file)) { i = indexLib(file, libs.get(file)!); cache.set(file, i); }
    return i;
  };
  const std = lib("stdfaust.lib");
  if (!std) throw new Error("stdfaust.lib is missing from the Faust library sources.");
  const seen = new Map<string, FunctionLicence>();
  const decls = new Map<string, Declaration>();

  const visit = (file: string, name: string, via: string) => {
    const key = `${file}:${name}`;
    const L = lib(file);
    const def = L?.defs.get(name);
    if (!L || !def || seen.has(key)) return;
    const own = L.declared.get(name);
    const header = [...L.headers].reverse().find((h) => h.line <= def.line);
    let licence: string, declaredAt: string;
    if (own) {
      licence = own.licence; declaredAt = `${file}:${own.line}`;
      decls.set(declaredAt, { at: declaredAt, licence, quote: own.quote });
    } else if (header) {
      licence = header.licence; declaredAt = `${file}:${header.line}-${header.endLine} (${header.name}${header.inferredFrom ? ", INFERRED" : ""})`;
      decls.set(declaredAt, { at: declaredAt, licence, quote: header.quote });
    } else if (L.fileLicence) {
      licence = L.fileLicence.licence; declaredAt = `${file}:${L.fileLicence.line}`;
      decls.set(declaredAt, { at: declaredAt, licence, quote: L.fileLicence.quote });
    } else {
      licence = "unknown"; declaredAt = `${file}: no declaration found`;
    }
    seen.set(key, { fn: `${via}`, file, line: def.line, licence, declaredAt });
    // What this definition calls: prefix.name into other libraries, and names defined in the same file.
    const body = stripComments(L.lines.slice(def.line - 1, def.end).join("\n")).replace(/^[^=]*=/, "");
    for (const m of body.matchAll(/\b([A-Za-z_]\w*)\.([A-Za-z_]\w*)\b/g)) {
      const target = L.prefixes.get(m[1]!);
      if (target) visit(target, m[2]!, `${m[1]}.${m[2]}`);
    }
    for (const m of body.matchAll(/(?<![.\w])([A-Za-z_]\w*)\b/g)) {
      if (m[1] !== name && L.defs.has(m[1]!)) visit(file, m[1]!, `${path.basename(file, ".lib")}::${m[1]}`);
    }
  };

  for (const m of stripComments(dsp).matchAll(/\b([A-Za-z_]\w*)\.([A-Za-z_]\w*)\b/g)) {
    const target = std.prefixes.get(m[1]!);
    if (target) visit(target, m[2]!, `${m[1]}.${m[2]}`);
  }
  return {
    functions: [...seen.values()].sort((a, b) => a.file.localeCompare(b.file) || a.fn.localeCompare(b.fn)),
    declarations: [...decls.values()].sort((a, b) => a.at.localeCompare(b.at)),
  };
}

/** Code we copied from a library into our own .dsp (a function written out with a change). It carries that library section's licence. */
export type Derived = { fn: string; file: string; note: string };

export type ModuleLicence = {
  /** The effective licence of the compiled module: the most restrictive of everything below. */
  licence: string;
  own: { licence: string; note: string };
  functions: FunctionLicence[];
  declarations: Declaration[];
  derived: (Derived & { licence: string; declaredAt: string })[];
  notes: string[];
};

export function moduleLicence(dsp: string, libs: Map<string, string>, derived: Derived[], notes: string[]): ModuleLicence {
  const { functions, declarations } = scanLibraryUse(dsp, libs);
  const extra = derived.map((d) => {
    const found = scanLibraryUse(`x = ${d.fn};`, libs);
    const hit = found.functions.find((f) => f.fn === d.fn && f.file === d.file);
    return { ...d, licence: hit?.licence ?? "unknown", declaredAt: hit?.declaredAt ?? `${d.file}: not found` };
  });
  const inferred = functions.filter((f) => f.declaredAt.includes("INFERRED"));
  if (inferred.length > 0) notes = [...notes, `Not stated in the library, inferred (see declarations): ${inferred.map((f) => f.fn).join(", ")}. The header of their section has no licence text; the same file's first section of that name states the LGPL with the Faust exception.`];
  const own = { licence: OWN, note: "Our own code (the .dsp file). The project has not chosen a licence for its own source yet; treated as permissive and as the least restrictive part." };
  return {
    licence: effectiveLicence([own.licence, ...functions.map((f) => f.licence), ...extra.map((d) => d.licence)]),
    own, functions, declarations, derived: extra, notes,
  };
}

/**
 * What the scan cannot see, per module: code written out in our .dsp from a library function (it
 * carries that function's licence), and remarks that belong next to the licence.
 */
export const LICENCE_EXTRAS: Record<string, { derived: Derived[]; notes: string[] }> = {
  autopan: {
    derived: [],
    notes: ["The LFO shapes, phase lock, S&H generator and four pan laws are original Creation Studio code. The parabolic sine approximation is an elementary polynomial expression, not copied library code."],
  },
  drive: {
    derived: [],
    notes: [
      "Original waveshapers, primitives and polyphase filters written from mathematics, with no third-party code copied. Parker, Zavalishin and Le Bivic, Reducing the Aliasing of Nonlinear Waveshaping Using Continuous-Time Convolution (DAFx 2016): first-order antiderivative divided differences with midpoint limit. Esqueda, Bilbao and Valimaki, Antialiasing for the Wavefolding and Wavewrapping Effects (DAFx 2017): periodic shaper antiderivatives. Papers are method references, not code dependencies.",
      "Soft/Tape use a bounded cubic approximation to a tanh-like knee; Tube uses unequal positive/negative saturation voltages; Hard is a unit clip; Fold is a periodic triangle. Bit intentionally quantizes/holds and is outside the shaping antialiasing path. Quality measurements and limits are in docs/reviews/inv-044-drive-report.md.",
      "All five shaping modes use 4x cascaded polyphase minimum-phase allpass halfbands. Soft/Tube/Tape/Hard use first-order ADAA and a two-tap alignment; Fold uses an original stable triangle-specific second-order ADAA. Four allpass sections per arm, numerically fitted from the phase equations. Exact dry and intentional-aliasing Bit are delayed seven host frames (0.145833 ms at 48 kHz), reported to graph compensation; IIR wet group delay varies with frequency. CPU qualification remains separate from alias qualification; see docs/reviews/inv-044-drive-report.md.",
    ],
  },
  proeq: { derived: [], notes: ["Matched filter equations adapted from Signalsmith DSP filters.h (https://github.com/Signalsmith-Audio/dsp/blob/main/filters.h), MIT. Retained notice in wam/proeq/THIRD_PARTY.md: MIT License. Copyright (c) 2021 Geraint Luff / Signalsmith Audio Ltd.\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the \"Software\"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE."] },
  promb: {
    derived: [],
    notes: [
      "Pro Multiband is our own: the LR4 crossover (xover.lib, RBJ cookbook biquads through fi.tf2), the dB-domain gain computers and soft knee (dyn.lib, after Giannoulis, Massberg and Reiss, JAES 2012, a method reference), the upward branch with its -70 to -80 dBFS floor, the OTT mapping and the soft ceiling are written from mathematics with no third-party code copied.",
      "Faust's compressors.lib xfer_ott (MIT, David Braun) was read for its structure only (three LR4 bands, a per-band mean-square envelope, up and down gain per band, time as a release scale); none of its fitted constants or code is used. FFcompressor_N_chan and peak_compression_gain_* (GPL-3.0-only) are not used, and the scan lists no function from compressors.lib.",
    ],
  },
  kick: { derived: [], notes: [] },
  psybass: {
    derived: [{ fn: "os.pulsetrainN", file: "oscillators.lib", note: "pulse(freq, pw) in psybass.dsp is os.pulsetrainN(2, freq, pw) with sawN's x*x replaced by sq(x), divided by the pulse's peak so its level does not change with the width" }],
    notes: [],
  },
  litesynth: {
    derived: [
      { fn: "os.pulsetrainN", file: "oscillators.lib", note: "the saw and pulse in litesynth.dsp are os.sawtooth / os.pulsetrainN(2, freq, pw) with sawN's x*x replaced by sq(x), copied from psybass.dsp; the pulse is divided by its peak (pnorm). The triangle and the sines are closed forms of our own." },
    ],
    notes: ["The copied blocks (glide, sq, the slide, ahdsrI, resoComp, the TPT stage) are our own code from psybass.dsp; the saw and pulse carry the licence of the library functions they were written out from (STK-4.3)."],
  },
  acid: {
    derived: [{ fn: "os.pulsetrainN", file: "oscillators.lib", note: "the saw in acid.dsp is os.sawtooth = sawN(2, f) with sawN's x*x written sq(x), as in psybass.dsp; the square is our own comparator on that saw (it does not use pulsetrainN)" }],
    notes: [
      "The filter is a coupled four-stage ladder solved with trapezoidal integrators; it does not use ve.diodeLadder (STK-4.3, Eric Tarr; scanned and permitted, but it costs a powf per sample).",
      "Adapted from Open303 (https://github.com/maddanio/open303, Source/DSPCode/rosic_TeeBeeFilter, rosic_Open303; MIT licence). What is taken: the TB_303 filter form (four coupled stages with the first at twice the rate, a feedback high-pass at 150 Hz, the cubic shaper in the feedback path only, k = 17 r), the resonance knob skew (1 - exp(-3 r)) / (1 - exp(-3)), the output gain (1 + r) ((k17 - 1) r + 1), the polynomial for k17, and (in later steps) its envelope and accent constants. Notice, as the licence requires: The MIT License. Copyright (c) 2009 Robin Schmidt (www.rs-met.com). Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the \"Software\"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.",
    ],
  },
  room: {
    derived: [],
    notes: ["Room is our own feedback delay network: no re.* function. It uses only primitives and library helpers (fi.allpass_comb, fi.tf1, ba.take, ba.tau2pole, ba.db2linear, ro.hadamard, si.bus, ma.*), each reported under its declared licence by the scan."],
  },
  zita: {
    derived: [],
    notes: [
      "re.zita_rev1_stereo is declared STK-4.3 (MIT-style) by the library's jos section. Its comments say the algorithm is the one used in the Linux reverb zita-rev1 by Fons Adriaensen (a GPL program); the Faust code is the library authors' own implementation under the licence they declare. We rely on that declaration.",
    ],
  },
};
