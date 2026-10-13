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
  const body = source.replace(/^declare\s+\w+\s+"[^"\n]*";[^\n]*$/gm, "");
  return `${symbol} = environment {\n${body}\n};`;
}
