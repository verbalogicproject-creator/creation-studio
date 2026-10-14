// Polish's display model: DOM-free. The face reads only what the module's own parameters say; a meter that the build does
// not have is not drawn (see `has`). Parameter names are the face lane's assumptions from `polish-dsp.md`.
import { clamp, meterReductionDb } from "../promb/model.ts";
export { clamp, meterReductionDb };

/** The four characters and what each one does in a few words (our own starting settings; the user tunes them by ear). */
export const CHARACTERS = [
  { name: "Tight", note: "Mono lows, a firm low band, lifted highs" },
  { name: "Warm", note: "Light compression, tube colour, wider mids" },
  { name: "Dense", note: "Compression and lift on every band, mids most" },
  { name: "Clean", note: "Only the glue compressor and the limiter" },
] as const;

export const BAND_NAMES = [
  { n: 1, name: "Low", meter: "gr_low", color: "#e8b967" },
  { n: 2, name: "Mid", meter: "gr_mid", color: "#75c0be" },
  { n: 3, name: "High", meter: "gr_high", color: "#a993db" },
] as const;

/** The parameters of the main tab; the Advanced tab holds every other writable one. */
export const MAIN_PARAMS = ["amount", "character", "auto_gain", "ceiling", "in_gain"] as const;

export const has = (names: readonly string[], ...wanted: string[]) => wanted.every((w) => names.includes(w));

export const characterNote = (character: number) => CHARACTERS[clamp(Math.round(character), 0, CHARACTERS.length - 1)]!.note;

/** The Amount text: "0 %" is the bit-exact bypass, so the face says so. */
export const amountText = (amount: number) => amount <= 0 ? "Off" : `${Math.round(clamp(amount, 0, 1) * 100)} %`;

/** The output reduction meter's 0..1 height for a reduction in dB (18 dB fills it). */
export const reductionLevel = (db: number) => clamp(db / 18, 0, 1);
