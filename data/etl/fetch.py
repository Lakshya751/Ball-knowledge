"""Wikidata extraction: SPARQL queries and their results as plain Python structures."""
from __future__ import annotations

import sys
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Dict, Iterable, List, Optional, Set

import config
from wikidata import Sparql, chunks, values_clause

MEN_NATIONAL_TEAM = "Q135408445"  # "men's national association football team"
FOOTBALL_CLUB = "Q476028"  # "association football club"
# P6087 "coach of sports team" qualifier P2868 (role) values that still mean "the manager".
HEAD_COACH_ROLES = ["Q1050607", "Q4895105", "Q379533", "Q136659823", "Q3246315"]


def log(msg: str) -> None:
    print(msg, file=sys.stderr, flush=True)


def _langs(langs: Iterable[str]) -> str:
    return ", ".join('"%s"' % l for l in langs)


def _year(value: Optional[str]) -> Optional[int]:
    """'1987-06-24T00:00:00Z' -> 1987; '-0050-..' / junk -> None."""
    if not value or value.startswith("-") or value.startswith("http"):
        return None
    try:
        return int(value[:4])
    except ValueError:
        return None


@dataclass
class Item:
    qid: str
    sitelinks: int = 0
    labels: Dict[str, str] = field(default_factory=dict)  # lang -> label
    alt: List[str] = field(default_factory=list)  # (en/mul) alternative labels
    birth_year: Optional[int] = None
    family_names: List[str] = field(default_factory=list)
    nicknames: List[str] = field(default_factory=list)
    birth_names: List[str] = field(default_factory=list)
    positions: List[str] = field(default_factory=list)


@dataclass
class Stint:
    person: str
    team: str
    start: Optional[int]
    end: Optional[int]


def fetch_labels(sq: Sparql, qids: List[str], label_langs: List[str], name: str,
                 batch: int = 300) -> Dict[str, Item]:
    """Sitelink count, labels (label_langs) and en/mul alt labels for each item."""
    items: Dict[str, Item] = {q: Item(q) for q in qids}
    for i, part in enumerate(chunks(sorted(qids), batch)):
        query = """
SELECT ?item ?sl ?label ?alt WHERE {
  %s
  ?item wikibase:sitelinks ?sl .
  OPTIONAL {
    { ?item rdfs:label ?label FILTER(LANG(?label) IN (%s)) }
    UNION
    { ?item skos:altLabel ?alt FILTER(LANG(?alt) IN (%s)) }
  }
}""" % (values_clause("item", part), _langs(label_langs), _langs(config.ALT_LABEL_LANGS))
        for row in sq.query(query, "%s-labels-%03d" % (name, i)):
            it = items[row["item"]]
            it.sitelinks = int(row.get("sl", 0))
            if "label" in row:
                it.labels[row["label__lang"]] = row["label"]
            if "alt" in row and row["alt"] not in it.alt:
                it.alt.append(row["alt"])
    return items


def fetch_person_details(sq: Sparql, items: Dict[str, Item], batch: int = 300) -> None:
    """Birth year, family names, nicknames, birth names and positions for people."""
    qids = sorted(items)
    for i, part in enumerate(chunks(qids, batch)):
        query = """
SELECT ?item ?birth ?fam ?nick ?bname ?pos WHERE {
  %s
  { ?item wdt:P569 ?birth }
  UNION { ?item wdt:P734 ?f . ?f rdfs:label ?fam FILTER(LANG(?fam) IN ("en", "mul")) }
  UNION { ?item wdt:P1449 ?nick }
  UNION { ?item wdt:P1477 ?bname }
  UNION { ?item wdt:P413 ?pos }
}""" % values_clause("item", part)
        for row in sq.query(query, "person-details-%03d" % i):
            it = items[row["item"]]
            if "birth" in row and it.birth_year is None:
                it.birth_year = _year(row["birth"])
            for key, target in (("fam", it.family_names), ("nick", it.nicknames),
                                ("bname", it.birth_names), ("pos", it.positions)):
                if key in row and row[key] not in target:
                    target.append(row[key])


def fetch_national_teams(sq: Sparql) -> List[dict]:
    """Men's senior national teams: team QID, country QID, sitelinks, team label."""
    query = """
SELECT ?team ?country ?sl ?label WHERE {
  ?team wdt:P31 wd:%s ; wikibase:sitelinks ?sl .
  OPTIONAL { ?team wdt:P1532 ?country }
  OPTIONAL { ?team rdfs:label ?label FILTER(LANG(?label) = "en") }
}""" % MEN_NATIONAL_TEAM
    return sq.query(query, "national-teams")


def fetch_season_participants(sq: Sparql) -> Dict[str, Set[str]]:
    """team QID -> set of competition QIDs it played a (recent enough) season of."""
    out: Dict[str, Set[str]] = defaultdict(set)
    comps = sorted(config.CLUB_SEASON_SOURCES)
    for i, part in enumerate(chunks(comps, 6)):
        query = """
SELECT DISTINCT ?comp ?team ?start ?point WHERE {
  %s
  ?season wdt:P3450 ?comp ; wdt:P1923 ?team .
  OPTIONAL { ?season wdt:P580 ?start }
  OPTIONAL { ?season wdt:P585 ?point }
}""" % values_clause("comp", part)
        for row in sq.query(query, "season-participants-%02d" % i):
            min_year = config.CLUB_SEASON_SOURCES[row["comp"]]
            year = _year(row.get("start")) or _year(row.get("point"))
            if min_year is None or year is None or year >= min_year:
                out[row["team"]].add(row["comp"])
    return out


def fetch_notable_clubs(sq: Sparql) -> Dict[str, int]:
    """Clubs notable on their own: QID -> sitelinks."""
    query = """
SELECT ?team ?sl ?country WHERE {
  ?team wdt:P31 wd:%s ; wikibase:sitelinks ?sl .
  FILTER(?sl >= %d)
  OPTIONAL { ?team wdt:P17 ?country }
}""" % (FOOTBALL_CLUB, min(config.CLUB_MIN_SITELINKS_WORLD, config.CLUB_MIN_SITELINKS_COUNTRY))
    out: Dict[str, int] = {}
    countries = set(config.CLUB_COUNTRIES)
    for row in sq.query(query, "notable-clubs"):
        sl = int(row["sl"])
        if sl >= config.CLUB_MIN_SITELINKS_WORLD or row.get("country") in countries:
            out[row["team"]] = sl
    return out


def fetch_player_stints(sq: Sparql, teams: List[str], min_sitelinks: int,
                        batch: int = 40) -> List[Stint]:
    """P54 (member of sports team) statements of people with >= min_sitelinks."""
    stints: List[Stint] = []
    for i, part in enumerate(chunks(sorted(teams), batch)):
        query = """
SELECT ?p ?team ?start ?end WHERE {
  %s
  ?p p:P54 ?st . ?st ps:P54 ?team .
  ?p wikibase:sitelinks ?sl . FILTER(?sl >= %d)
  OPTIONAL { ?st pq:P580 ?start }
  OPTIONAL { ?st pq:P582 ?end }
}""" % (values_clause("team", part), min_sitelinks)
        rows = sq.query(query, "player-stints-%04d" % i)
        for row in rows:
            stints.append(Stint(row["p"], row["team"], _year(row.get("start")), _year(row.get("end"))))
        if i % 10 == 0:
            log("    player stints batch %d (%d rows so far)" % (i, len(stints)))
    return stints


def fetch_sitelinks(sq: Sparql, qids: List[str], name: str, batch: int = 1500) -> Dict[str, int]:
    """QID -> number of Wikipedia (and sister project) sitelinks."""
    out: Dict[str, int] = {}
    for i, part in enumerate(chunks(sorted(qids), batch)):
        query = "SELECT ?item ?sl WHERE { %s ?item wikibase:sitelinks ?sl . }" % values_clause("item", part)
        for row in sq.query(query, "%s-sitelinks-%03d" % (name, i)):
            out[row["item"]] = int(row["sl"])
    return out


def fetch_manager_stints(sq: Sparql, teams: List[str], min_sitelinks: int,
                         batch: int = 40) -> List[Stint]:
    """Head coach stints, from the team side (P286) and the person side (P6087).

    Two separate queries per batch: a UNION of both made the query planner scan all of P6087.
    P6087 statements with a role qualifier (P2868) are kept only for head-coach-like roles.
    """
    stints: List[Stint] = []
    allowed = set(HEAD_COACH_ROLES)
    for i, part in enumerate(chunks(sorted(teams), batch)):
        team_side = """
SELECT ?m ?team ?start ?end WHERE {
  %s
  ?team p:P286 ?st . ?st ps:P286 ?m .
  ?m wikibase:sitelinks ?sl . FILTER(?sl >= %d)
  OPTIONAL { ?st pq:P580 ?start }
  OPTIONAL { ?st pq:P582 ?end }
}""" % (values_clause("team", part), min_sitelinks)
        person_side = """
SELECT ?m ?team ?st ?start ?end ?role WHERE {
  %s
  ?st ps:P6087 ?team . ?m p:P6087 ?st .
  ?m wikibase:sitelinks ?sl . FILTER(?sl >= %d)
  OPTIONAL { ?st pq:P2868 ?role }
  OPTIONAL { ?st pq:P580 ?start }
  OPTIONAL { ?st pq:P582 ?end }
}""" % (values_clause("team", part), min_sitelinks)
        for row in sq.query(team_side, "manager-team-side-%04d" % i):
            if row["m"].startswith("Q"):
                stints.append(Stint(row["m"], row["team"], _year(row.get("start")), _year(row.get("end"))))
        statements: Dict[str, dict] = {}
        for row in sq.query(person_side, "manager-person-side-%04d" % i):
            s = statements.setdefault(row["st"], {"row": row, "roles": set()})
            if "role" in row:
                s["roles"].add(row["role"])
        for s in statements.values():
            row = s["row"]
            if s["roles"] and not (s["roles"] & allowed):
                continue
            stints.append(Stint(row["m"], row["team"], _year(row.get("start")), _year(row.get("end"))))
    return stints
