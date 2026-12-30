#!/usr/bin/env python3
"""Ad-hoc queries over the built seed + relations (handy for prompt answer sets).

    python3 data/etl/query.py find barcelona               # ids whose name/alias matches
    python3 data/etl/query.py both club:fc-barcelona club:real-madrid-cf
    python3 data/etl/query.py both club:fc-barcelona club:real-madrid-cf --role manager
    python3 data/etl/query.py squad country:brazil --since 1990
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Dict, List, Optional, Set

ETL_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(ETL_DIR))
from textnorm import normalize  # noqa: E402

REPO = ETL_DIR.parent.parent


def load(seed_dir: Path, out_dir: Path):
    entities = {e["id"]: e for e in json.loads((seed_dir / "entities.json").read_text("utf-8"))}
    aliases = json.loads((seed_dir / "aliases.json").read_text("utf-8"))
    stints = json.loads((out_dir / "stints.json").read_text("utf-8"))
    return entities, aliases, stints


def members(stints: List[list], team: str, role: str, since: Optional[int]) -> Set[str]:
    out = set()
    for person, t, r, start, end in stints:
        if t != team or r != role:
            continue
        if since is not None and (end or start or 9999) < since:
            continue
        out.add(person)
    return out


def main(argv: Optional[List[str]] = None) -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("cmd", choices=["find", "both", "squad"])
    ap.add_argument("args", nargs="+")
    ap.add_argument("--role", default="player", choices=["player", "manager"])
    ap.add_argument("--since", type=int, default=None, help="only stints ending in/after this year")
    ap.add_argument("--seed-dir", default=str(REPO / "data" / "seed"))
    ap.add_argument("--out-dir", default=str(ETL_DIR / "out"))
    a = ap.parse_args(argv)
    entities, aliases, stints = load(Path(a.seed_dir), Path(a.out_dir))

    if a.cmd == "find":
        q = normalize(" ".join(a.args))
        hits: Dict[str, str] = {}
        for e in entities.values():
            if q in normalize(e["canonicalName"]):
                hits[e["id"]] = e["canonicalName"]
        for al in aliases:
            if q == normalize(al["alias"]):
                hits[al["entityId"]] = "%s  (alias %r)" % (entities[al["entityId"]]["canonicalName"], al["alias"])
        for i in sorted(hits, key=lambda i: -entities[i].get("popularity", 0))[:40]:
            print("%-45s %s" % (i, hits[i]))
        return

    sets = [members(stints, t, a.role, a.since) for t in a.args]
    result = set.intersection(*sets) if sets else set()
    for i in sorted(result, key=lambda i: (-entities[i].get("popularity", 0), i)):
        print("%5d  %-40s %s" % (entities[i].get("popularity", 0), i, entities[i]["canonicalName"]))
    print("-- %d %ss" % (len(result), a.role), file=sys.stderr)


if __name__ == "__main__":
    main()
