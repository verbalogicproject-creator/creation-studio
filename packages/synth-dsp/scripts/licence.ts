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
  delay3d: { derived: [], notes: ["SADIE II D1 (Neumann KU100), modified minimum-phase horizontal HRIRs. Copyright 2018 University of York. Apache-2.0: https://www.apache.org/licenses/LICENSE-2.0 . Armstrong, Thresh, Murphy and Kearney (2018), Applied Sciences 8(11), 2029, doi:10.3390/app8112029. Common onset removed; mirror-averaged magnitude; onset ITD retained separately. Fixed 48 kHz coefficients; no raw WAVs shipped.", "\n                                 Apache License\n                           Version 2.0, January 2004\n                        http://www.apache.org/licenses/\n\n   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION\n\n   1. Definitions.\n\n      \"License\" shall mean the terms and conditions for use, reproduction,\n      and distribution as defined by Sections 1 through 9 of this document.\n\n      \"Licensor\" shall mean the copyright owner or entity authorized by\n      the copyright owner that is granting the License.\n\n      \"Legal Entity\" shall mean the union of the acting entity and all\n      other entities that control, are controlled by, or are under common\n      control with that entity. For the purposes of this definition,\n      \"control\" means (i) the power, direct or indirect, to cause the\n      direction or management of such entity, whether by contract or\n      otherwise, or (ii) ownership of fifty percent (50%) or more of the\n      outstanding shares, or (iii) beneficial ownership of such entity.\n\n      \"You\" (or \"Your\") shall mean an individual or Legal Entity\n      exercising permissions granted by this License.\n\n      \"Source\" form shall mean the preferred form for making modifications,\n      including but not limited to software source code, documentation\n      source, and configuration files.\n\n      \"Object\" form shall mean any form resulting from mechanical\n      transformation or translation of a Source form, including but\n      not limited to compiled object code, generated documentation,\n      and conversions to other media types.\n\n      \"Work\" shall mean the work of authorship, whether in Source or\n      Object form, made available under the License, as indicated by a\n      copyright notice that is included in or attached to the work\n      (an example is provided in the Appendix below).\n\n      \"Derivative Works\" shall mean any work, whether in Source or Object\n      form, that is based on (or derived from) the Work and for which the\n      editorial revisions, annotations, elaborations, or other modifications\n      represent, as a whole, an original work of authorship. For the purposes\n      of this License, Derivative Works shall not include works that remain\n      separable from, or merely link (or bind by name) to the interfaces of,\n      the Work and Derivative Works thereof.\n\n      \"Contribution\" shall mean any work of authorship, including\n      the original version of the Work and any modifications or additions\n      to that Work or Derivative Works thereof, that is intentionally\n      submitted to Licensor for inclusion in the Work by the copyright owner\n      or by an individual or Legal Entity authorized to submit on behalf of\n      the copyright owner. For the purposes of this definition, \"submitted\"\n      means any form of electronic, verbal, or written communication sent\n      to the Licensor or its representatives, including but not limited to\n      communication on electronic mailing lists, source code control systems,\n      and issue tracking systems that are managed by, or on behalf of, the\n      Licensor for the purpose of discussing and improving the Work, but\n      excluding communication that is conspicuously marked or otherwise\n      designated in writing by the copyright owner as \"Not a Contribution.\"\n\n      \"Contributor\" shall mean Licensor and any individual or Legal Entity\n      on behalf of whom a Contribution has been received by Licensor and\n      subsequently incorporated within the Work.\n\n   2. Grant of Copyright License. Subject to the terms and conditions of\n      this License, each Contributor hereby grants to You a perpetual,\n      worldwide, non-exclusive, no-charge, royalty-free, irrevocable\n      copyright license to reproduce, prepare Derivative Works of,\n      publicly display, publicly perform, sublicense, and distribute the\n      Work and such Derivative Works in Source or Object form.\n\n   3. Grant of Patent License. Subject to the terms and conditions of\n      this License, each Contributor hereby grants to You a perpetual,\n      worldwide, non-exclusive, no-charge, royalty-free, irrevocable\n      (except as stated in this section) patent license to make, have made,\n      use, offer to sell, sell, import, and otherwise transfer the Work,\n      where such license applies only to those patent claims licensable\n      by such Contributor that are necessarily infringed by their\n      Contribution(s) alone or by combination of their Contribution(s)\n      with the Work to which such Contribution(s) was submitted. If You\n      institute patent litigation against any entity (including a\n      cross-claim or counterclaim in a lawsuit) alleging that the Work\n      or a Contribution incorporated within the Work constitutes direct\n      or contributory patent infringement, then any patent licenses\n      granted to You under this License for that Work shall terminate\n      as of the date such litigation is filed.\n\n   4. Redistribution. You may reproduce and distribute copies of the\n      Work or Derivative Works thereof in any medium, with or without\n      modifications, and in Source or Object form, provided that You\n      meet the following conditions:\n\n      (a) You must give any other recipients of the Work or\n          Derivative Works a copy of this License; and\n\n      (b) You must cause any modified files to carry prominent notices\n          stating that You changed the files; and\n\n      (c) You must retain, in the Source form of any Derivative Works\n          that You distribute, all copyright, patent, trademark, and\n          attribution notices from the Source form of the Work,\n          excluding those notices that do not pertain to any part of\n          the Derivative Works; and\n\n      (d) If the Work includes a \"NOTICE\" text file as part of its\n          distribution, then any Derivative Works that You distribute must\n          include a readable copy of the attribution notices contained\n          within such NOTICE file, excluding those notices that do not\n          pertain to any part of the Derivative Works, in at least one\n          of the following places: within a NOTICE text file distributed\n          as part of the Derivative Works; within the Source form or\n          documentation, if provided along with the Derivative Works; or,\n          within a display generated by the Derivative Works, if and\n          wherever such third-party notices normally appear. The contents\n          of the NOTICE file are for informational purposes only and\n          do not modify the License. You may add Your own attribution\n          notices within Derivative Works that You distribute, alongside\n          or as an addendum to the NOTICE text from the Work, provided\n          that such additional attribution notices cannot be construed\n          as modifying the License.\n\n      You may add Your own copyright statement to Your modifications and\n      may provide additional or different license terms and conditions\n      for use, reproduction, or distribution of Your modifications, or\n      for any such Derivative Works as a whole, provided Your use,\n      reproduction, and distribution of the Work otherwise complies with\n      the conditions stated in this License.\n\n   5. Submission of Contributions. Unless You explicitly state otherwise,\n      any Contribution intentionally submitted for inclusion in the Work\n      by You to the Licensor shall be under the terms and conditions of\n      this License, without any additional terms or conditions.\n      Notwithstanding the above, nothing herein shall supersede or modify\n      the terms of any separate license agreement you may have executed\n      with Licensor regarding such Contributions.\n\n   6. Trademarks. This License does not grant permission to use the trade\n      names, trademarks, service marks, or product names of the Licensor,\n      except as required for reasonable and customary use in describing the\n      origin of the Work and reproducing the content of the NOTICE file.\n\n   7. Disclaimer of Warranty. Unless required by applicable law or\n      agreed to in writing, Licensor provides the Work (and each\n      Contributor provides its Contributions) on an \"AS IS\" BASIS,\n      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or\n      implied, including, without limitation, any warranties or conditions\n      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A\n      PARTICULAR PURPOSE. You are solely responsible for determining the\n      appropriateness of using or redistributing the Work and assume any\n      risks associated with Your exercise of permissions under this License.\n\n   8. Limitation of Liability. In no event and under no legal theory,\n      whether in tort (including negligence), contract, or otherwise,\n      unless required by applicable law (such as deliberate and grossly\n      negligent acts) or agreed to in writing, shall any Contributor be\n      liable to You for damages, including any direct, indirect, special,\n      incidental, or consequential damages of any character arising as a\n      result of this License or out of the use or inability to use the\n      Work (including but not limited to damages for loss of goodwill,\n      work stoppage, computer failure or malfunction, or any and all\n      other commercial damages or losses), even if such Contributor\n      has been advised of the possibility of such damages.\n\n   9. Accepting Warranty or Additional Liability. While redistributing\n      the Work or Derivative Works thereof, You may choose to offer,\n      and charge a fee for, acceptance of support, warranty, indemnity,\n      or other liability obligations and/or rights consistent with this\n      License. However, in accepting such obligations, You may act only\n      on Your own behalf and on Your sole responsibility, not on behalf\n      of any other Contributor, and only if You agree to indemnify,\n      defend, and hold each Contributor harmless for any liability\n      incurred by, or claims asserted against, such Contributor by reason\n      of your accepting any such warranty or additional liability.\n\n   END OF TERMS AND CONDITIONS\n\n   APPENDIX: How to apply the Apache License to your work.\n\n      To apply the Apache License to your work, attach the following\n      boilerplate notice, with the fields enclosed by brackets \"[]\"\n      replaced with your own identifying information. (Don't include\n      the brackets!)  The text should be enclosed in the appropriate\n      comment syntax for the file format. We also recommend that a\n      file or class name and description of purpose be included on the\n      same \"printed page\" as the copyright notice for easier\n      identification within third-party archives.\n\n   Copyright [yyyy] [name of copyright owner]\n\n   Licensed under the Apache License, Version 2.0 (the \"License\");\n   you may not use this file except in compliance with the License.\n   You may obtain a copy of the License at\n\n       http://www.apache.org/licenses/LICENSE-2.0\n\n   Unless required by applicable law or agreed to in writing, software\n   distributed under the License is distributed on an \"AS IS\" BASIS,\n   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.\n   See the License for the specific language governing permissions and\n   limitations under the License."] },
  drive: {
    derived: [],
    notes: [
      "Original waveshapers, primitives and polyphase filters written from mathematics, with no third-party code copied. Parker, Zavalishin and Le Bivic, Reducing the Aliasing of Nonlinear Waveshaping Using Continuous-Time Convolution (DAFx 2016): first-order antiderivative divided differences with midpoint limit. Esqueda, Bilbao and Valimaki, Antialiasing for the Wavefolding and Wavewrapping Effects (DAFx 2017): periodic shaper antiderivatives. Papers are method references, not code dependencies.",
      "Soft/Tape use a bounded cubic approximation to a tanh-like knee; Tube uses unequal positive/negative saturation voltages; Hard is a unit clip; Fold is a periodic triangle. Bit intentionally quantizes/holds and is outside the shaping antialiasing path. Quality measurements and limits are in docs/reviews/inv-044-drive-report.md.",
      "All five shaping modes use 4x cascaded polyphase minimum-phase allpass halfbands. Soft/Tube/Tape/Hard use first-order ADAA and a two-tap alignment; Fold uses an original stable triangle-specific second-order ADAA. Four allpass sections per arm, numerically fitted from the phase equations. Exact dry and intentional-aliasing Bit are delayed seven host frames (0.145833 ms at 48 kHz), reported to graph compensation; IIR wet group delay varies with frequency. CPU qualification remains separate from alias qualification; see docs/reviews/inv-044-drive-report.md.",
    ],
  },
  proeq: { derived: [], notes: ["Matched filter equations adapted from Signalsmith DSP filters.h (https://github.com/Signalsmith-Audio/dsp/blob/main/filters.h), MIT. Retained notice in wam/proeq/THIRD_PARTY.md: MIT License. Copyright (c) 2021 Geraint Luff / Signalsmith Audio Ltd.\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the \"Software\"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE."] },
  polish: { derived: [], notes: [
    "Original Apache-2.0 character mapping, soft-knee gain computers, LR4 filters and ADAA shaping. dyn.lib/xover.lib/drive.lib/driveos.lib are Creation Studio's own shared mathematics; no external compressor or preset code copied.",
    "truepeak.lib is an original four-phase Blackman-windowed sinc interpolator and stereo-linked conservative look-ahead gain computer. BS.1770 is a method reference; no standard's example coefficients or third-party source copied. Constant 102-frame timeline delay (6 shaping alignment plus 96 limiter).",
  ] },
  limiter: { derived: [], notes: [
    "Original sample limiter retained verbatim as the default. Optional true_peak uses Creation Studio's truepeak.lib (original Apache-2.0 four-phase FIR and linked conservative gain bound); both modes delay audio 96 frames. No compressors.lib limiting functions used.",
  ] },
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
