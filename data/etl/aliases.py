"""Alias generation, filtering, surname rules, dedup and the ambiguity report.

Pure functions (no I/O) so they are easy to unit test.
"""
from __future__ import annotations

import re
from collections import defaultdict
from typing import Dict, Iterable, List, Optional, Sequence, Set, Tuple

from textnorm import is_latin_text, normalize, umlaut_variant

# Tokens stripped from club names to produce the short form ("Arsenal F.C." -> "Arsenal").
CLUB_AFFIXES = {
    "fc", "afc", "cf", "sc", "ac", "as", "ss", "ssc", "us", "cd", "rc", "rcd", "sd", "ud", "ca",
    "sl", "sv", "vfb", "vfl", "tsg", "bv", "fk", "nk", "sk", "if", "bk", "ik", "aik", "cfc",
    "calcio", "club", "football", "futbol", "fútbol", "futebol", "clube", "de", "f", "c", "a",
    "1", "1899", "1909", "1846", "1907", "1904", "1900", "1910", "04", "05", "09", "s", "p", "a",
    "spa", "sad", "plc",
}
# Words that may lead the short form but never stand alone as an alias.
_STOP_SHORT = {"real", "club", "sporting", "athletic", "atletico", "inter", "racing", "united", "city",
               "deportivo", "olympique", "sport", "union", "dynamo", "dinamo", "red", "royal", "stade"}
_COMMA = re.compile(r",")


def is_good_alias(alias: str, max_len: int = 50) -> bool:
    """Reject aliases that are useless or harmful for matching."""
    a = alias.strip()
    if not a or len(a) > max_len:
        return False
    if _COMMA.search(a):  # "Messi, Lionel" style catalogue inversions
        return False
    if not is_latin_text(a):  # Cyrillic, Arabic, CJK, ... (players can't type them)
        return False
    n = normalize(a)
    if len(n.replace(" ", "")) < 2:
        return False
    if n.isdigit():
        return False
    return True


def club_short_names(label: str) -> List[str]:
    """Strip legal/sport affixes from a club name: 'Arsenal F.C.' -> ['Arsenal'].

    Works on the original string so accents and capitalisation are kept.
    """
    words = label.replace(".", ". ").split()
    def key(w: str) -> str:
        return normalize(w)
    kept = list(words)
    # strip affix tokens from both ends
    while kept and (key(kept[0]) in CLUB_AFFIXES or key(kept[0]) == ""):
        kept.pop(0)
    while kept and (key(kept[-1]) in CLUB_AFFIXES or key(kept[-1]) == ""):
        kept.pop()
    out: List[str] = []
    short = " ".join(kept).replace(" .", ".").strip(" .")
    short = re.sub(r"\s+", " ", short)
    if short and normalize(short) != normalize(label):
        n = normalize(short)
        if len(n) >= 3 and n not in _STOP_SHORT and not n.isdigit():
            out.append(short)
    return out


def country_from_team_label(label: str) -> str:
    """'Brazil men's national football team' -> 'Brazil'."""
    return re.sub(
        r"\s+(men'?s\s+)?national\s+(association\s+)?(football|soccer)\s+team$", "", label, flags=re.I
    ).strip()


def surname_candidates(canonical: str, family_names: Sequence[str]) -> List[str]:
    """Surname-only forms of a person's display name.

    Uses Wikidata family names (P734) that appear verbatim (normalized) at the END of the
    display name, so "Luis Enrique" (family name Martínez) gets none and mononyms get none.
    """
    cn = normalize(canonical)
    tokens = cn.split()
    if len(tokens) < 2:
        return []
    out: List[str] = []
    for fam in family_names:
        fn = normalize(fam)
        if not fn or fn == cn:
            continue
        if cn.endswith(" " + fn):
            # take the original-cased suffix of the canonical name with the same token count
            orig_tokens = canonical.split()
            k = len(fn.split())
            if len(orig_tokens) >= k + 1:
                cand = " ".join(orig_tokens[-k:])
                if normalize(cand) == fn:
                    out.append(cand)
                    continue
            out.append(fam)
    return out


def choose_surname_aliases(
    holders: Dict[str, List[Tuple[str, float]]],
    other_names: Dict[str, Set[str]],
    dominance: float,
) -> Dict[str, str]:
    """Decide which surname-only aliases are safe.

    holders: normalized surname -> [(entity_id, popularity)] of all people with that surname
             (as a surname candidate).
    other_names: normalized name/alias -> entity ids that already use it as a full name or alias
                 (clubs, countries, mononym players...). A surname clashing with another
                 entity's name is only kept if the holder dominates it too.
    Returns entity_id -> normalized surname for the accepted ones.
    """
    accepted: Dict[str, str] = {}
    for surname, people in holders.items():
        ranked = sorted(people, key=lambda p: (-p[1], p[0]))
        top_id, top_pop = ranked[0]
        rivals = [p for p in ranked[1:] if p[0] != top_id]
        clash = other_names.get(surname, set()) - {top_id}
        if clash:
            continue
        if not rivals:
            accepted[top_id] = surname
        elif top_pop >= dominance * max(rivals[0][1], 1e-9):
            accepted[top_id] = surname
    return accepted


def expand_variants(names: Iterable[str]) -> List[str]:
    """Add German-style umlaut transliterations (Özil -> Oezil)."""
    out: List[str] = []
    for n in names:
        out.append(n)
        v = umlaut_variant(n)
        if v:
            out.append(v)
    return out


def dedup_aliases(
    rows: Iterable[Tuple[str, str]], canonical_norm: Dict[str, str]
) -> List[Tuple[str, str]]:
    """Drop duplicate (entityId, normalize(alias)) pairs and aliases equal to the canonical name.

    Keeps the first spelling seen. Rows for unknown entities are dropped.
    """
    seen: Set[Tuple[str, str]] = set()
    out: List[Tuple[str, str]] = []
    for entity_id, alias in rows:
        if entity_id not in canonical_norm:
            continue
        n = normalize(alias)
        if not n or n == canonical_norm[entity_id]:
            continue
        key = (entity_id, n)
        if key in seen:
            continue
        seen.add(key)
        out.append((entity_id, alias.strip()))
    return out


def ambiguity_report(
    entities: Sequence[dict], aliases: Sequence[Tuple[str, str]], min_popularity: float = 0
) -> List[dict]:
    """Normalized forms (aliases or canonical names) that point at more than one entity,
    where at least one of the entities reaches the alias via a non-canonical alias.

    Pure canonical-name collisions (two different "David Silva"s) are included too: the
    matcher has to disambiguate those as well.
    """
    by_id = {e["id"]: e for e in entities}
    index: Dict[str, Dict[str, str]] = defaultdict(dict)  # norm -> entity_id -> via
    for e in entities:
        index[normalize(e["canonicalName"])][e["id"]] = "name"
    for entity_id, alias in aliases:
        index[normalize(alias)].setdefault(entity_id, "alias")
    report: List[dict] = []
    for norm, targets in index.items():
        if len(targets) < 2:
            continue
        ents = sorted(
            ({"id": i, "name": by_id[i]["canonicalName"], "popularity": by_id[i].get("popularity", 0),
              "via": via} for i, via in targets.items() if i in by_id),
            key=lambda x: (-x["popularity"], x["id"]),
        )
        if ents and ents[0]["popularity"] >= min_popularity:
            report.append({"alias": norm, "count": len(ents), "entities": ents})
    report.sort(key=lambda r: (-r["entities"][0]["popularity"], r["alias"]))
    return report


def pick_aliases(candidates: Sequence[str], limit: int) -> List[str]:
    """Keep at most `limit` distinct (by normalized form) candidates, in priority order."""
    seen: Set[str] = set()
    out: List[str] = []
    for c in candidates:
        n = normalize(c)
        if n in seen:
            continue
        seen.add(n)
        out.append(c)
        if len(out) >= limit:
            break
    return out


def best_label(labels: Dict[str, str], prefer: Sequence[str] = ("en", "mul")) -> Optional[str]:
    for lang in prefer:
        if labels.get(lang):
            return labels[lang]
    for lang in sorted(labels):
        if is_latin_text(labels[lang]):
            return labels[lang]
    return None
