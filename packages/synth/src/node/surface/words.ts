/** No two equal words in a row, ignoring case: "Delay Delay feedback" becomes "Delay feedback". */
export const plainWords = (text: string) => text.trim().split(/\s+/).filter((w, i, all) => w && (i === 0 || w.toLowerCase() !== all[i - 1]!.toLowerCase())).join(" ");

/** Track first; include a module only when it adds identity, then the parameter label. */
export function instanceName(track: string, module: string, label = ""): string {
  const parts = [track, module, label].map((part) => part.trim()).filter(Boolean);
  return plainWords(parts.filter((part, i) => parts.findIndex((other) => other.toLowerCase() === part.toLowerCase()) === i).join(" "));
}
