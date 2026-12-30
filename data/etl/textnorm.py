"""Text helpers shared by the ETL.

`normalize` is a port of lib/normalize.ts (see docs/DATA_FORMAT.md). Do not change it
without changing the TypeScript version in the same PR.
"""
from __future__ import annotations

import re
import unicodedata
from typing import Optional

FOLDS = str.maketrans(
    {
        "ß": "ss", "ø": "o", "Ø": "o", "æ": "ae", "Æ": "ae", "œ": "oe", "Œ": "oe",
        "ł": "l", "Ł": "l", "đ": "d", "Đ": "d", "ı": "i", "þ": "th", "Þ": "th",
    }
)
_NON_ALNUM = re.compile(r"[^a-z0-9]+")


def normalize(s: str) -> str:
    """Port of lib/normalize.ts: NFKD, drop marks, fold, lowercase, collapse non [a-z0-9]."""
    s = unicodedata.normalize("NFKD", s)
    # JS strips \p{M} (Mn, Mc, Me). unicodedata.combining() misses some Mc/Me marks,
    # so test the general category instead.
    s = "".join(c for c in s if not unicodedata.category(c).startswith("M"))
    s = s.translate(FOLDS).lower()
    return _NON_ALNUM.sub(" ", s).strip()


def slugify(s: str) -> str:
    """Lowercase ASCII slug [a-z0-9-]. Dots/apostrophes are dropped first ("F.C." -> "fc")."""
    s = s.replace(".", "").replace("'", "").replace("’", "")
    return normalize(s).replace(" ", "-")


def is_latin_text(s: str) -> bool:
    """True if every letter in `s` is a Latin-script letter (digits/punctuation are fine)."""
    for c in s:
        if c.isalpha() and "LATIN" not in unicodedata.name(c, ""):
            return False
    return True


_GERMANIC = str.maketrans({"ä": "ae", "ö": "oe", "ü": "ue", "Ä": "Ae", "Ö": "Oe", "Ü": "Ue"})


def umlaut_variant(s: str) -> Optional[str]:
    """German-style transliteration (Özil -> Oezil, München -> Muenchen), or None if unchanged."""
    v = s.translate(_GERMANIC)
    return v if v != s else None
