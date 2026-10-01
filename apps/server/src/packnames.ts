// What a sample pack's folder and file names say, as CLAIMS. A pack is a folder of one-shots already cut and sorted, so nothing is detected: the top folder's
// name is the type, and a file name may carry a tempo and a key ("@icceplugg MELODY 140 BPM A# Phrygian KYOTO.wav"). Both are read here by plain rules and are
// only ever shown as "name says", never as measured: the pack's author may be wrong, and the studio measures a sample by DSP when it is used. Pure; no I/O.

/** The types the studio's drum kit knows (the same words as the chop's guesses). */
export type PackType = "kick" | "snare" | "clap" | "hat-closed" | "hat-open" | "cymbal" | "perc" | "other";

const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Top folder name to our type; a folder with no entry has no type (its lower-case name is a free tag). FX is the "other" class, the pad that takes what is none of the rest. */
const FOLDER_TYPES: Record<string, PackType> = {
  KICKS: "kick",
  KICK: "kick",
  SNARES: "snare",
  SNARE: "snare",
  CLAPS: "clap",
  CLAP: "clap",
  SNAPS: "clap",
  SNAP: "clap",
  HIHATS: "hat-closed",
  HIHAT: "hat-closed",
  HATS: "hat-closed",
  OPENHATS: "hat-open",
  OPENHAT: "hat-open",
  CRASH: "cymbal",
  CRASHES: "cymbal",
  CYMBALS: "cymbal",
  PERCS: "perc",
  PERC: "perc",
  PERCUSSION: "perc",
  FX: "other",
};

/** The type a top folder stands for (undefined when it is not one of the known ones), and the free tag it always has (the folder's name in lower case). */
export function folderType(folder: string): { type: PackType | undefined; tag: string } {
  return { type: FOLDER_TYPES[norm(folder)], tag: folder.trim().toLowerCase() };
}

export type NameClaims = {
  /** The tempo the name says, e.g. 140. */
  bpm?: number;
  /** The key the name says: the tonic ("A#"), the mode as written ("Phrygian", "minor"), and the words to show ("A# Phrygian"). */
  key?: { tonic: string; mode?: string; text: string };
};

const MODE_WORDS: Record<string, string> = { min: "minor", minor: "minor", maj: "major", major: "major", phrygian: "Phrygian", dorian: "Dorian", lydian: "Lydian", mixolydian: "Mixolydian", aeolian: "Aeolian", locrian: "Locrian", ionian: "Ionian" };

/**
 * The tempo and key a file's name claims. A tempo is a number of two or three digits before "BPM" (20 to 400). A key is a note letter A to G in capitals, with # or b,
 * and a mode glued on ("C#min", "Fm") or in the next word ("A# Phrygian", "C Phrygian"); a lone capital letter with neither is NOT a key (it may be "A" of anything).
 * The producer tag ("@name") and the file extension are ignored.
 */
export function nameClaims(fileName: string): NameClaims {
  const base = fileName.replace(/\.[A-Za-z0-9]{1,5}$/, "");
  const out: NameClaims = {};
  const bpm = /\b(\d{2,3})\s*BPM\b/i.exec(base);
  if (bpm !== null) {
    const n = Number(bpm[1]);
    if (n >= 20 && n <= 400) out.bpm = n;
  }
  const tokens = base.split(/\s+/).filter((t) => t !== "" && !t.startsWith("@"));
  for (let i = 0; i < tokens.length; i++) {
    const m = /^([A-G])([#b]?)((?:min(?:or)?|maj(?:or)?|m)?)$/.exec(tokens[i]!);
    if (m === null) continue;
    const tonic = `${m[1]}${m[2]}`;
    const glued = m[3] === "" ? undefined : m[3] === "m" ? "minor" : MODE_WORDS[m[3]!];
    const next = MODE_WORDS[(tokens[i + 1] ?? "").toLowerCase()];
    const mode = glued ?? next;
    // a letter with nothing to say it is a key (no sharp, no flat, no mode) is just a letter
    if (m[2] === "" && mode === undefined) continue;
    out.key = { tonic, ...(mode === undefined ? {} : { mode }), text: mode === undefined ? tonic : `${tonic} ${mode}` };
    break;
  }
  return out;
}

/** "name says: 140 BPM, A# Phrygian", or undefined when the name says neither. Always worded as a claim. */
export function claimText(c: NameClaims): string | undefined {
  const parts = [c.bpm === undefined ? undefined : `${c.bpm} BPM`, c.key?.text].filter((x): x is string => x !== undefined);
  return parts.length === 0 ? undefined : `name says: ${parts.join(", ")}`;
}
