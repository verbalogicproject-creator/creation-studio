// Brief-specified sanitising design: NLKE-declared_core (Apache-2.0; upstream unavailable).
// TypeScript adaptation with Unicode terms. See NOTICE.
export function queryTerms(words: string): string[] {
  const clean = words.normalize("NFC").toLowerCase().replace(/([\p{L}\p{M}\p{N}])['’]s\b/gu, "$1");
  return [...new Set(clean.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu) ?? [])];
}
/** MATCH operators, quotes, prefixes and column syntax are always literal terms. */
export const sanitiseFts = (words: string): string => queryTerms(words).map((t) => `"${t}"`).join(" OR ");
