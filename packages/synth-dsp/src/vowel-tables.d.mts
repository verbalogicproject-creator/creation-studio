export const VOWEL_LETTERS: readonly ["a", "e", "i", "o", "u"];
export const VOWEL_TABLES: Record<"bass" | "tenor", Record<"a" | "e" | "i" | "o" | "u", { f1: number; f2: number; f3: number; level: [number, number, number]; bw: [number, number, number] }>>;
