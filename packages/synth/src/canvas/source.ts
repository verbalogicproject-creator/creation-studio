/** Expand our local libraries before embedding a module, as the DSP build does.
 * The caller reads the files; this layer is also usable by pure canvas codegen. */
export function inlineCanvasLibraries(source: string, libraries: Readonly<Record<string, string>>): string {
  return source.replace(/^import\("(\w+\.lib)"\);[ \t]*$/gm, (whole, name: string) => {
    if (name === "stdfaust.lib" || libraries[name] === undefined) return whole;
    return `// ---- ${name} (inlined) ----\n${libraries[name]}\n// ---- end ${name} ----`;
  });
}

/** Isolate every module's definitions, including its own inlined library helpers.
 * Module metadata belongs to the standalone program; the canvas supplies its own. */
export function canvasEnvironment(symbol: string, source: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(symbol)) throw new Error(`Invalid Faust environment symbol: ${symbol}`);
  const body = source.replace(/^declare\s+\w+\s+"[^"\n]*";[^\n]*$/gm, (line) => `// Module metadata: ${line}`);
  return `${symbol} = environment {\n${body}\n};`;
}

/** Native controls called mix/bypass must not alias the canvas wrapper controls.
 * Wrap just those widgets in a UI group; all module mathematics stays intact. */
export function isolateCanvasControls(source: string): string {
  const widgets = /\b(?:hslider|vslider|nentry|checkbox)\(\s*"(?:mix|bypass)(?:\[[^"\]]*\])*"/g;
  let result = "", at = 0;
  for (const match of source.matchAll(widgets)) {
    const start = match.index;
    if (start < at) continue;
    let end = start + match[0].length, depth = 1, quoted = false;
    for (; end < source.length && depth > 0; end++) {
      const char = source[end]!;
      if (char === "\\" && quoted) { end++; continue; }
      if (char === '"') quoted = !quoted;
      if (!quoted) { if (char === "(") depth++; else if (char === ")") depth--; }
    }
    if (depth !== 0) throw new Error("A module control has an unclosed Faust expression.");
    result += source.slice(at, start) + `vgroup("params", ${source.slice(start, end)})`;
    at = end;
  }
  return result + source.slice(at);
}

/** Parameter spelling shared by codegen, cables, macros and the page contract. */
export const canvasParam = (node: string, param: string) => `${node}/${param === "mix" || param === "bypass" ? `params/${param}` : param}`;
