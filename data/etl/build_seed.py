#!/usr/bin/env python3
"""Build data/seed/entities.json and data/seed/aliases.json from Wikidata.

Usage (from the repo root):
    python3 data/etl/build_seed.py            # uses the cache in data/raw/ when present
    python3 data/etl/build_seed.py --refresh  # re-download everything
    python3 data/etl/build_seed.py --offline  # cache only, fail if something is missing

See data/etl/README.md for the pipeline, the merge rule and the output files.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
from collections import defaultdict
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Set, Tuple

ETL_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(ETL_DIR))

import config  # noqa: E402
import fetch  # noqa: E402
from aliases import (  # noqa: E402
    best_label, choose_surname_aliases, club_short_names, country_from_team_label,
    expand_variants, is_good_alias, pick_aliases, surname_candidates, ambiguity_report,
)
from merge import Candidate, assign_ids, merge_aliases, merge_entities  # noqa: E402
from textnorm import is_latin_text, normalize  # noqa: E402
import pageviews  # noqa: E402
import popularity as pop  # noqa: E402
from wikidata import Sparql  # noqa: E402

REPO = ETL_DIR.parent.parent
CURRENT_YEAR = 2026
log = fetch.log


# ----------------------------------------------------------------------------------------
# helpers
# ----------------------------------------------------------------------------------------
def read_json(path: Path, default):
    if not path.exists():
        return default
    return json.loads(path.read_text("utf-8"))


def write_rows(path: Path, rows: List[dict]) -> int:
    """JSON array, one compact object per line (diff-friendly, small)."""
    body = ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in rows)
    text = "[\n" + body + "\n]\n" if rows else "[]\n"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, "utf-8")
    return len(text.encode("utf-8"))


def score_popularity(
    cands: List[Candidate], pv_qid: Dict[str, str], views: Dict[str, int]
) -> Tuple[Dict[str, int], Dict[str, list]]:
    """QID -> 0..10,000 popularity, blending pageviews (where known) with sitelinks.

    The sitelinks -> pageviews fallback fit is done per kind (global fit if a kind has too few
    samples). Returns the scores and the fits used.
    """
    by_kind: Dict[str, List[Tuple[float, float]]] = defaultdict(list)
    all_pairs: List[Tuple[float, float]] = []
    for c in cands:
        v = views.get(pv_qid.get(c.qid, c.qid))
        if v is not None:
            by_kind[c.kind].append((v, c.popularity))
            all_pairs.append((v, c.popularity))
    global_fit = pop.fit_pv_from_sitelinks(all_pairs)
    fits = {k: pop.fit_pv_from_sitelinks(p) if len(p) >= 50 else global_fit for k, p in by_kind.items()}
    out: Dict[str, int] = {}
    for c in cands:
        v = views.get(pv_qid.get(c.qid, c.qid))
        out[c.qid] = pop.popularity(c.popularity, v, fits.get(c.kind, global_fit))
    return out, {k: [round(a, 4), round(b, 4)] for k, (a, b) in fits.items()}


def covered_years(stints: Iterable[fetch.Stint]) -> int:
    """Rough career length: distinct calendar years covered (+2 per undated stint)."""
    years: Set[int] = set()
    undated = 0
    for s in stints:
        if s.start is None and s.end is None:
            undated += 1
            continue
        start = s.start if s.start is not None else s.end - 2  # type: ignore[operator]
        end = s.end
        if end is None:  # open-ended: recent starts are probably ongoing
            end = CURRENT_YEAR if start >= CURRENT_YEAR - 12 else start + 3
        if end < start or end - start > 40:
            undated += 1
            continue
        years.update(range(start, end + 1))
    return len(years) + 2 * undated


def decide_kind(player_stints: List[fetch.Stint], manager_stints: List[fetch.Stint]) -> str:
    """'manager' if the person's in-scope coaching career outweighs the playing career."""
    if not manager_stints:
        return "player"
    if not player_stints:
        return "manager"
    return "manager" if covered_years(manager_stints) > covered_years(player_stints) else "player"


def resolve_curated(entries: List[dict], cands: List[Candidate]) -> List[Tuple[Candidate, dict]]:
    """Match curated rows ({qid} or {name, kind}) to candidates."""
    by_qid = {c.qid: c for c in cands}
    by_name: Dict[Tuple[str, str], List[Candidate]] = defaultdict(list)
    for c in cands:
        by_name[(c.kind, normalize(c.name))].append(c)
    out = []
    for e in entries:
        c: Optional[Candidate] = None
        if e.get("qid"):
            c = by_qid.get(e["qid"])
        else:
            kinds = [e["kind"]] if e.get("kind") not in ("player", "manager") else ["player", "manager"]
            matches = [m for k in kinds for m in by_name.get((k, normalize(e["name"])), [])]
            if not matches:  # fall back to Wikidata labels/aliases (display name may differ)
                n = normalize(e["name"])
                matches = [m for m in cands if m.kind in kinds and n in m.names]
            if matches:
                c = max(matches, key=lambda m: m.popularity)
        if c is None:
            log("  ! curated entry not found: %s" % json.dumps(e, ensure_ascii=False))
            continue
        out.append((c, e))
    return out


# ----------------------------------------------------------------------------------------
# pipeline
# ----------------------------------------------------------------------------------------
def build(args: argparse.Namespace) -> None:
    sq = Sparql(REPO / "data" / "raw" / "wikidata", refresh=args.refresh, offline=args.offline)
    seed_dir = Path(args.seed_dir)
    out_dir = Path(args.out_dir)

    # -------- countries (men's national teams) --------
    log("countries ...")
    team_rows = fetch.fetch_national_teams(sq)
    best_team: Dict[str, dict] = {}
    for r in team_rows:
        sl = int(r["sl"])
        if sl < config.COUNTRY_MIN_SITELINKS:
            continue
        key = r.get("country") or r["team"]
        if key not in best_team or sl > int(best_team[key]["sl"]):
            best_team[key] = r
    nt_qids = sorted({r["team"] for r in best_team.values()})
    team_items = fetch.fetch_labels(sq, nt_qids, ["en", "mul"], "national-teams")
    country_items = fetch.fetch_labels(sq, sorted(best_team), config.TEAM_LABEL_LANGS, "countries")

    # -------- clubs --------
    log("clubs ...")
    season = fetch.fetch_season_participants(sq)
    notable = fetch.fetch_notable_clubs(sq)
    club_qids = sorted((set(season) | set(notable)) - set(nt_qids) - set(best_team))
    club_items = fetch.fetch_labels(sq, club_qids, config.TEAM_LABEL_LANGS, "clubs")
    club_items = {q: it for q, it in club_items.items()
                  if it.sitelinks >= config.CLUB_MIN_SITELINKS and best_label(it.labels)}
    core_clubs = {q for q, comps in season.items() if comps & set(config.CORE_SEASON_SOURCES)}

    # -------- competitions --------
    log("competitions ...")
    comp_items = fetch.fetch_labels(sq, sorted(config.COMPETITIONS), config.TEAM_LABEL_LANGS, "competitions")

    # -------- people --------
    log("players ...")
    teams = sorted(club_items) + nt_qids
    p_stints = fetch.fetch_player_stints(sq, teams, config.STINT_FETCH_MIN_SITELINKS)
    log("managers ...")
    m_stints = fetch.fetch_manager_stints(sq, teams, config.MANAGER_MIN_SITELINKS)
    by_player: Dict[str, List[fetch.Stint]] = defaultdict(list)
    by_manager: Dict[str, List[fetch.Stint]] = defaultdict(list)
    for s in p_stints:
        by_player[s.person].append(s)
    for s in m_stints:
        by_manager[s.person].append(s)
    sitelinks = fetch.fetch_sitelinks(sq, sorted(set(by_player) | set(by_manager)), "people")

    people: Set[str] = set()
    for p, stints in by_player.items():
        sl = sitelinks.get(p, 0)
        if sl >= config.PLAYER_MIN_SITELINKS or (
            sl >= config.PLAYER_MIN_SITELINKS_CORE and any(s.team in core_clubs for s in stints)
        ):
            people.add(p)
    for p in by_manager:
        if sitelinks.get(p, 0) >= config.MANAGER_MIN_SITELINKS:
            people.add(p)
    people -= set(club_items) | set(best_team) | set(nt_qids) | set(comp_items)
    log("  %d people selected" % len(people))
    person_items = fetch.fetch_labels(sq, sorted(people), config.PERSON_LABEL_LANGS, "people")
    fetch.fetch_person_details(sq, person_items)
    position_qids = sorted({p for it in person_items.values() for p in it.positions})
    position_items = fetch.fetch_labels(sq, position_qids, ["en"], "positions") if position_qids else {}

    # -------- candidates + alias candidates --------
    log("entities ...")
    cands: List[Candidate] = []
    alias_src: Dict[str, List[str]] = {}  # qid -> alias candidates (priority order)
    family: Dict[str, List[str]] = {}

    def add(qid: str, kind: str, name: str, pop: float, aliases: List[str],
            birth: Optional[int] = None) -> Candidate:
        c = Candidate(qid=qid, kind=kind, name=name, popularity=pop, birth_year=birth)
        cands.append(c)
        alias_src[qid] = aliases
        c.names = {normalize(a) for a in aliases} | {normalize(name)}
        return c

    for q, it in comp_items.items():
        name = best_label(it.labels)
        if not name:
            continue
        al = [l for lang, l in sorted(it.labels.items()) if lang not in ("en",)] + it.alt
        add(q, "competition", name, it.sitelinks, al)

    country_by_team: Dict[str, str] = {}
    for key, r in best_team.items():
        team = team_items.get(r["team"])
        country = country_items.get(key)
        team_label = best_label(team.labels) if team else None
        name = country_from_team_label(team_label) if team_label else None
        if not name or name == team_label:
            name = best_label(country.labels) if country else name
        if not name:
            continue
        al: List[str] = []
        if team:
            al += [team_label or ""] + team.alt
        if country:
            al += [l for _, l in sorted(country.labels.items())] + country.alt
        add(key, "country", name, team.sitelinks if team else int(r["sl"]), al)
        country_by_team[r["team"]] = key

    for q, it in club_items.items():
        name = best_label(it.labels)
        assert name
        al: List[str] = club_short_names(name)
        others = it.alt + [l for _, l in sorted(it.labels.items())]
        for o in others:
            al.append(o)
            al.extend(club_short_names(o))
        add(q, "club", name, it.sitelinks, al)

    for q, it in person_items.items():
        name = best_label(it.labels)
        if not name or not is_latin_text(name):
            continue
        kind = decide_kind(by_player.get(q, []), by_manager.get(q, []))
        al = [l for _, l in sorted(it.labels.items())] + it.nicknames + it.alt + it.birth_names
        add(q, kind, name, it.sitelinks, al, it.birth_year)
        family[q] = surname_candidates(name, it.family_names)

    # -------- ids (stable, merged with pre-existing rows) --------
    existing_entities: List[dict] = [] if args.no_merge else read_json(seed_dir / "entities.json", [])
    existing_aliases: List[dict] = [] if args.no_merge else read_json(seed_dir / "aliases.json", [])
    extra = read_json(REPO / "data" / "prompts" / "entities_extra.json", [])
    extra_aliases = read_json(REPO / "data" / "prompts" / "aliases_extra.json", [])
    by_id: Dict[str, dict] = {e["id"]: e for e in existing_entities}
    for e in extra:
        by_id[e["id"]] = {k: v for k, v in e.items() if k != "aliases"}
        for a in e.get("aliases", []):
            extra_aliases.append({"entityId": e["id"], "alias": a})
    existing_all = list(by_id.values())
    pinned = read_json(ETL_DIR / "curated" / "pinned_ids.json", {})
    pinned = {k: v for k, v in pinned.items() if not k.startswith("_")}
    assign_ids(cands, existing_all, pinned)
    cand_by_qid = {c.qid: c for c in cands}
    # Display-name overrides where the Wikidata label is confusing ("Ronaldo" -> "Ronaldo Nazário").
    for q, name in read_json(ETL_DIR / "curated" / "display_names.json", {}).items():
        if q in cand_by_qid and not q.startswith("_"):
            c = cand_by_qid[q]
            alias_src[q] = [c.name] + alias_src[q]
            c.name = name
    # Hand-curated display names (data/prompts/entities_extra.json) beat Wikidata labels
    # ("Liverpool" rather than "Liverpool F.C."); the label stays as an alias.
    extra_names = {e["id"]: e["canonicalName"] for e in extra if e.get("canonicalName")}
    for c in cands:
        name = extra_names.get(c.id)  # type: ignore[arg-type]
        if name and name != c.name:
            alias_src[c.qid] = [c.name] + alias_src[c.qid]
            c.name = name

    # -------- aliases --------
    log("aliases ...")
    curated = resolve_curated(read_json(ETL_DIR / "curated" / "aliases.json", []), cands)
    curated_by_qid: Dict[str, List[str]] = defaultdict(list)
    for c, e in curated:
        curated_by_qid[c.qid].extend(e["aliases"])
    blocked: Set[Tuple[str, str]] = set()
    for c, e in resolve_curated(read_json(ETL_DIR / "curated" / "alias_blocklist.json", []), cands):
        blocked.update((c.id, normalize(a)) for a in e["aliases"])  # type: ignore[misc]

    # surnames: only when unambiguous across the whole dataset
    holders: Dict[str, List[Tuple[str, float]]] = defaultdict(list)
    for q, fams in family.items():
        c = cand_by_qid[q]
        for f in fams:
            holders[normalize(f)].append((c.id, c.popularity))  # type: ignore[arg-type]
    other_names: Dict[str, Set[str]] = defaultdict(set)
    for c in cands:
        for n in c.names:
            other_names[n].add(c.id)  # type: ignore[arg-type]
    for e in existing_all:
        other_names[normalize(e["canonicalName"])].add(e["id"])
    accepted = choose_surname_aliases(holders, other_names, config.SURNAME_DOMINANCE)

    etl_alias_rows: List[Tuple[str, str]] = []
    for c in cands:
        cn = normalize(c.name)
        person = c.kind in ("player", "manager")
        pri: List[str] = list(curated_by_qid.get(c.qid, []))
        if person and c.id in accepted:
            pri += [f for f in family.get(c.qid, []) if normalize(f) == accepted[c.id]]  # type: ignore[index]
        pri += [c.name]  # its umlaut variant, if any (the name itself is dropped later)
        pri += alias_src[c.qid]
        pri = [a.strip() for a in expand_variants(pri) if a and is_good_alias(a, config.MAX_ALIAS_LEN)]
        pri = [a for a in pri if normalize(a) != cn]
        limit = config.MAX_ALIASES_PER_PERSON if person else config.MAX_ALIASES_PER_TEAM
        n_cur = len(curated_by_qid.get(c.qid, []))
        for a in pick_aliases(pri, max(limit, n_cur)):
            etl_alias_rows.append((c.id, a))  # type: ignore[arg-type]

    # -------- popularity: enwiki pageviews (top N + prompt answers) blended with sitelinks --------
    log("popularity ...")
    # countries: the national team's article, not the country's
    pv_qid = {key: r["team"] for key, r in best_team.items()}
    views: Dict[str, int] = {}
    if not args.no_pageviews:
        answer_ids = {a["entityId"] for a in read_json(seed_dir / "prompt_answers.json", [])}
        ranked = sorted(cands, key=lambda c: (-c.popularity, c.qid))
        chosen = {c.qid for c in ranked[: config.PAGEVIEWS_TOP_N]} | {c.qid for c in cands if c.id in answer_ids}
        targets = sorted({pv_qid.get(q, q) for q in chosen if q.startswith("Q")})
        titles = pageviews.fetch_enwiki_titles(sq, targets)
        start, end = pageviews.last_12_months(args.pageviews_month)
        pv = pageviews.Pageviews(REPO / "data" / "raw" / "pageviews", start, end, offline=args.offline)
        views = pv.annual_views(titles)
        log("  pageviews %s..%s for %d of %d entities (%d requests)"
            % (start[:6], end[:6], len(views), len(cands), pv.requests_made))
    scores, fits = score_popularity(cands, pv_qid, views)

    # -------- merge + write --------
    etl_entities = [
        {"id": c.id, "kind": c.kind, "canonicalName": c.name, "wikidataId": c.qid
         if c.qid.startswith("Q") else None, "popularity": scores[c.qid]}
        for c in cands
    ]
    # A pre-existing (hand-curated) display name that the ETL replaces stays as an alias.
    for c in cands:
        old = by_id.get(c.id)
        if old and normalize(old["canonicalName"]) != normalize(c.name):
            etl_alias_rows.append((c.id, old["canonicalName"]))  # type: ignore[arg-type]
    entities = merge_entities(etl_entities, existing_all)
    prev_alias_rows = [(a["entityId"], a["alias"]) for a in existing_aliases + extra_aliases]
    alias_rows = merge_aliases(etl_alias_rows, prev_alias_rows, entities, blocked)

    size_e = write_rows(seed_dir / "entities.json", entities)
    size_a = write_rows(seed_dir / "aliases.json", alias_rows)

    report = ambiguity_report(entities, [(a["entityId"], a["alias"]) for a in alias_rows],
                              min_popularity=config.AMBIGUITY_REPORT_MIN_POPULARITY)
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "ambiguous_aliases.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=1) + "\n", "utf-8")

    # relations for prompt generation: who played for / managed which in-scope team
    id_of = {c.qid: c.id for c in cands}
    for team_q, key in country_by_team.items():
        id_of[team_q] = id_of.get(key, "")
    stint_rows = []
    for role, src in (("player", p_stints), ("manager", m_stints)):
        for s in src:
            pid, tid = id_of.get(s.person), id_of.get(s.team)
            if pid and tid and pid != tid:
                stint_rows.append([pid, tid, role, s.start, s.end])
    stint_rows = sorted({json.dumps(r): r for r in stint_rows}.values(), key=lambda r: (r[0], r[3] or 0, r[1]))
    write_rows(out_dir / "stints.json", stint_rows)  # type: ignore[arg-type]
    pos_label = {q: best_label(it.labels) or q for q, it in position_items.items()}
    facts = {}
    for q, it in person_items.items():
        if q in id_of and id_of[q]:
            facts[id_of[q]] = {"born": it.birth_year, "positions": sorted({pos_label.get(p, p) for p in it.positions})}
    for q, comps in season.items():
        if q in id_of:
            facts[id_of[q]] = {"competitions": sorted(id_of[c] for c in comps if c in id_of)}
    (out_dir / "facts.json").write_text(
        "{\n" + ",\n".join("%s:%s" % (json.dumps(k), json.dumps(v, ensure_ascii=False, separators=(",", ":")))
                           for k, v in sorted(facts.items())) + "\n}\n", "utf-8")

    counts: Dict[str, int] = defaultdict(int)
    for e in entities:
        counts[e["kind"]] += 1
    summary = {
        "entities": len(entities), "aliases": len(alias_rows), "byKind": dict(sorted(counts.items())),
        "entitiesBytes": size_e, "aliasesBytes": size_a, "ambiguousAliases": len(report),
        "stints": len(stint_rows), "sparqlRequests": sq.requests_made,
        "withPageviews": len(views), "pageviewFallbackFits": fits,
    }
    (out_dir / "build_summary.json").write_text(json.dumps(summary, indent=1) + "\n", "utf-8")
    log(json.dumps(summary, indent=1))


def main(argv: Optional[List[str]] = None) -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--refresh", action="store_true", help="ignore the download cache")
    ap.add_argument("--offline", action="store_true", help="use only the download cache")
    ap.add_argument("--no-merge", action="store_true",
                    help="do not union with the current entities.json/aliases.json (pinned ids still apply)")
    ap.add_argument("--no-pageviews", action="store_true",
                    help="skip Wikipedia pageviews; popularity from sitelinks only")
    ap.add_argument("--pageviews-month", type=lambda s: dt.date.fromisoformat(s + "-01"),
                    default=dt.date.today(), metavar="YYYY-MM",
                    help="pageviews cover the 12 months before this month (default: current month)")
    ap.add_argument("--seed-dir", default=str(REPO / "data" / "seed"))
    ap.add_argument("--out-dir", default=str(ETL_DIR / "out"))
    build(ap.parse_args(argv))


if __name__ == "__main__":
    main()
