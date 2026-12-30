/**
 * Client-side name normaliser (used by the mock matcher and the reveal search).
 * Lowercase, strip accents (Mbappé -> mbappe), drop apostrophes, collapse
 * punctuation to single spaces, drop a leading "the".
 * Deliberately a client copy: client code never imports lib/normalize.ts.
 */
export function normalizeName(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/^the /, "");
}
