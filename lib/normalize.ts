/**
 * Canonical text normalization. OWNER: Architect (shared contract).
 *
 * This exact algorithm is also implemented by the Python ETL
 * (data/etl) to fill `normalized_name` / `normalized_alias`. If you change it,
 * update docs/DATA_FORMAT.md and the ETL in the same PR.
 *
 * Steps:
 *  1. Unicode NFKD decompose, drop combining marks (Mbappé -> Mbappe)
 *  2. Transliterate a few letters NFKD leaves intact (ß, ø, æ, œ, ł, đ, ı, þ)
 *  3. Lowercase
 *  4. Replace every run of non [a-z0-9] characters with a single space
 *  5. Trim
 */
const EXTRA_FOLDS: Record<string, string> = {
  ß: "ss",
  ø: "o",
  Ø: "o",
  æ: "ae",
  Æ: "ae",
  œ: "oe",
  Œ: "oe",
  ł: "l",
  Ł: "l",
  đ: "d",
  Đ: "d",
  ı: "i",
  þ: "th",
  Þ: "th",
};

export function normalize(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .replace(/[ßøØæÆœŒłŁđĐıþÞ]/g, (c) => EXTRA_FOLDS[c] ?? c)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}
