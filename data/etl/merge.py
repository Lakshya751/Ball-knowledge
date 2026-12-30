"""Id assignment and the merge with pre-existing / hand-curated seed rows.

Rules (see README):
* Ids never change once published. An ETL entity reuses the id of a pre-existing entity
  with the same wikidataId, an id pinned in curated/pinned_ids.json, or (for pre-existing
  entities without a wikidataId) the id of a same-named entity of a compatible kind.
* Pre-existing entities/aliases that the ETL did not produce are kept (union). For the same
  id, ETL fields win.
"""
from __future__ import annotations

import sys
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Dict, Iterable, List, Optional, Sequence, Set, Tuple

from aliases import dedup_aliases
from textnorm import normalize, slugify

KINDS = ("player", "club", "country", "competition", "manager")
PERSON_KINDS = {"player", "manager"}


def log(msg: str) -> None:
    print(msg, file=sys.stderr, flush=True)


@dataclass
class Candidate:
    """An entity produced by the ETL before it has an id."""
    qid: str
    kind: str
    name: str
    popularity: float
    birth_year: Optional[int] = None
    names: Set[str] = field(default_factory=set)  # normalized canonical name + aliases
    id: Optional[str] = None


def _kind_group(kind: str) -> str:
    return "person" if kind in PERSON_KINDS else kind


def _qid_num(qid: str) -> int:
    try:
        return int(qid[1:])
    except ValueError:
        return 1 << 62


def _pick_dominant(matches: List[Candidate], dominance: float = 3.0) -> Optional[Candidate]:
    if not matches:
        return None
    ranked = sorted(matches, key=lambda c: (-c.popularity, _qid_num(c.qid)))
    if len(ranked) == 1 or ranked[0].popularity >= dominance * max(ranked[1].popularity, 1e-9):
        return ranked[0]
    return None


def assign_ids(
    candidates: Sequence[Candidate],
    existing: Sequence[dict],
    pinned: Dict[str, str],
) -> None:
    """Set `.id` (and possibly `.kind`) on every candidate, in place. Deterministic."""
    used: Set[str] = {e["id"] for e in existing}
    claimed: Set[str] = set()
    by_qid: Dict[str, str] = {}
    for e in existing:
        q = e.get("wikidataId")
        if q and q not in by_qid:
            by_qid[q] = e["id"]

    def claim(c: Candidate, entity_id: str) -> None:
        c.id = entity_id
        prefix = entity_id.split(":", 1)[0]
        if prefix in KINDS and _kind_group(prefix) == _kind_group(c.kind):
            c.kind = prefix  # keep kind consistent with a reused id
        claimed.add(entity_id)
        used.add(entity_id)

    # 1. explicit pins, 2. same wikidataId as an existing row
    for c in candidates:
        for source in (pinned, by_qid):
            entity_id = source.get(c.qid)
            if entity_id and entity_id not in claimed:
                claim(c, entity_id)
                break

    # 3. existing rows without a wikidataId: match by name within the same kind group
    by_name: Dict[Tuple[str, str], List[Candidate]] = defaultdict(list)
    by_alias: Dict[Tuple[str, str], List[Candidate]] = defaultdict(list)
    for c in candidates:
        if c.id:
            continue
        g = _kind_group(c.kind)
        by_name[(g, normalize(c.name))].append(c)
        for n in c.names:
            by_alias[(g, n)].append(c)
    for e in existing:
        if e.get("wikidataId") or e["id"] in claimed:
            continue
        key = (_kind_group(e["kind"]), normalize(e["canonicalName"]))
        match = _pick_dominant([c for c in by_name.get(key, []) if not c.id])
        if match is None:
            match = _pick_dominant([c for c in by_alias.get(key, []) if not c.id])
        if match is not None:
            log("  id match by name: %s -> %s (%s)" % (e["id"], match.qid, match.name))
            claim(match, e["id"])

    # 4. fresh ids: most popular first gets the bare slug
    fresh = sorted((c for c in candidates if not c.id), key=lambda c: (-c.popularity, _qid_num(c.qid)))
    for c in fresh:
        slug = slugify(c.name) or c.qid.lower()
        base = "%s:%s" % (c.kind, slug)
        options = [base]
        if c.birth_year:
            options.append("%s-%d" % (base, c.birth_year))
        options.append("%s-%s" % (base, c.qid.lower()))
        for opt in options:
            if opt not in used:
                claim(c, opt)
                break
        else:  # pragma: no cover - qid suffix is unique unless ids were hand-made that way
            n = 2
            while "%s-%d" % (options[-1], n) in used:
                n += 1
            claim(c, "%s-%d" % (options[-1], n))


def merge_entities(etl: Sequence[dict], existing: Sequence[dict]) -> List[dict]:
    """Union by id; ETL fields win. A kept pre-existing row whose wikidataId is now owned by a
    different ETL entity loses the wikidataId (it must stay unique)."""
    out: Dict[str, dict] = {}
    for e in existing:
        out[e["id"]] = dict(e)
    for e in etl:
        merged = dict(out.get(e["id"], {}))
        merged.update(e)
        out[e["id"]] = merged
    etl_qids = {e["wikidataId"]: e["id"] for e in etl if e.get("wikidataId")}
    seen_qids: Set[str] = set(etl_qids)
    for e in out.values():
        q = e.get("wikidataId")
        if not q:
            continue
        owner = etl_qids.get(q)
        if (owner and owner != e["id"]) or (not owner and q in seen_qids):
            log("  dropping duplicate wikidataId %s from kept row %s" % (q, e["id"]))
            e["wikidataId"] = None
        seen_qids.add(q)
    return [_entity_row(out[i]) for i in sorted(out)]


def _entity_row(e: dict) -> dict:
    """Canonical field order, defaults filled."""
    return {
        "id": e["id"],
        "kind": e["kind"],
        "canonicalName": e["canonicalName"],
        "wikidataId": e.get("wikidataId") or None,
        "popularity": e.get("popularity", 0) or 0,
    }


def merge_aliases(
    etl: Iterable[Tuple[str, str]],
    existing: Iterable[Tuple[str, str]],
    entities: Sequence[dict],
    blocked: Set[Tuple[str, str]] = frozenset(),
) -> List[dict]:
    """Union of ETL and pre-existing aliases, deduplicated by (entityId, normalize(alias)).

    `blocked` holds (entityId, normalized alias) pairs that must never be emitted.
    """
    canon = {e["id"]: normalize(e["canonicalName"]) for e in entities}
    rows = [(i, a) for i, a in list(etl) + list(existing) if (i, normalize(a)) not in blocked]
    dropped = sum(1 for i, _ in rows if i not in canon)
    if dropped:
        log("  dropping %d aliases of unknown entities" % dropped)
    kept = dedup_aliases(rows, canon)
    kept.sort(key=lambda r: r[0])  # stable: keeps per-entity priority order
    return [{"entityId": i, "alias": a} for i, a in kept]
