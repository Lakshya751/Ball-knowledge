#!/usr/bin/env python3
"""Draft prompt generator: builds *draft* bank files from Wikipedia / Wikidata / the ETL.

Drafts are written to data/prompts/drafts/<id>.json (gitignored). They are NOT bank files: every
draft must be reviewed and fact-checked (see docs/QUESTIONS.md) and then promoted with
`generate.py promote <id>`, which copies it into bank/ and appends the new entities/aliases it
needs to entities_extra.json / aliases_extra.json.

Templates (run `generate.py <template> -h` for options):

  squad          Players in one nation's squad on a Wikipedia "<tournament> squads" page
                   generate.py squad --page "2006 FIFA World Cup squads" --section Italy --id italy-2006-squad
  overlap        Senior first-team players of BOTH clubs. Candidates = Wikipedia category
                 intersection ("<Club> players") + ETL stints; each candidate's infobox is parsed and
                 only *senior* spells (clubsN, not youth_clubsN, no "(guest)", caps > 0) count.
                   generate.py overlap --a "Chelsea F.C." --b "Arsenal F.C." --id arsenal-and-chelsea
  managers       People who managed a club (Wikipedia category "<Club> managers" + infobox
                 manager_clubsN check; caretakers are flagged, not removed)
                   generate.py managers --club "Tottenham Hotspur F.C." --id tottenham-managers
  wc-scorers     Players of one nation who scored at a men's World Cup (goalscorer lists of every
                 "<year> FIFA World Cup" article, own goals excluded)
                   generate.py wc-scorers --codes ENG --id england-world-cup-scorers
  final-scorers  Goalscorers in a list of final articles ({{Football box}} goals1/goals2;
                 own goals and shoot-outs excluded)
                   generate.py final-scorers --pages-file finals.txt --id euro-final-scorers
  winners        Clubs that won a competition (Wikidata: seasons P3450=<competition> with P1346 winner)
                   generate.py winners --competition Q18756 --id coppa-italia-winners
  nations        National teams that took part in a tournament (Wikidata P1923 participants of
                 every edition, P3450=<tournament>)
                   generate.py nations --tournament Q170645 --id afcon-nations
  links          Every link in a section (or one table column) of a Wikipedia list page, kept if it
                 looks like the wanted kind (from the page description); prune by hand.
                   generate.py links --page "PFA Players' Player of the Year" --section Winners --column 1 --kind player --id pfa-poty
  career         Clubs a player played for (senior clubsN) or teams a manager managed (manager_clubsN),
                 from the person's infobox; several --person give the union.
                   generate.py career --person "Zlatan Ibrahimović" --id zlatan-clubs
                   generate.py career --person "Carlo Ancelotti" --role manager --id ancelotti-clubs
  lineup         Players who appeared for one side in a match (starting XI + {{subon}} substitutes)
                   generate.py lineup --page "2005 UEFA Champions League final" --team 2 --id liverpool-2005-final
  titles         Any hand-made list of English Wikipedia titles (one per line, "#" comments) ->
                 resolved to entities. The catch-all for award lists, hosts, records...
                   generate.py titles --file my_list.txt --kind player --id pfa-player-of-the-year

Common options: --id (required), --text, --difficulty, --category, --source (repeatable).

  promote        generate.py promote <id> [--force]   draft -> bank (after review!)
  check-aliases  generate.py check-aliases <id>       show how each answer can be typed, and
                                                      surname / partial-name collisions in the set

Resolution: each Wikipedia title is resolved (redirects followed) to its Wikidata QID and matched
against data/seed/entities.json + entities_extra.json by wikidataId. Unmatched titles become
proposed new entities (slug id, canonicalName = title without the "(…)" disambiguator,
popularity estimated from the Wikidata sitelink count with the ETL's fallback fit).

Network etiquette: generic User-Agent, no personal info, responses cached in data/raw/prompts-cache/
(gitignored), exponential back-off on 429/5xx, one request at a time. Standard library only.
"""
import argparse
import hashlib
import json
import math
import os
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
SEED = os.path.join(ROOT, "data", "seed")
DRAFTS = os.path.join(HERE, "drafts")
BANK = os.path.join(HERE, "bank")
CACHE = os.path.join(ROOT, "data", "raw", "prompts-cache")
STINTS = os.path.join(ROOT, "data", "etl", "out", "stints.json")
UA = "BallKnowledgePrompts/0.1 (football trivia prompt builder)"
WP_API = "https://en.wikipedia.org/w/api.php"
WD_API = "https://www.wikidata.org/w/api.php"
WDQS = "https://query.wikidata.org/sparql"
TODAY = time.strftime("%Y-%m-%d")

FOLDS = str.maketrans({"ß": "ss", "ø": "o", "Ø": "o", "æ": "ae", "Æ": "ae", "œ": "oe", "Œ": "oe",
                       "ł": "l", "Ł": "l", "đ": "d", "Đ": "d", "ı": "i", "þ": "th", "Þ": "th"})


def normalize(s):
    s = "".join(c for c in unicodedata.normalize("NFKD", s) if not unicodedata.combining(c))
    s = s.translate(FOLDS).lower()
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def slugify(s):
    return normalize(s).replace(" ", "-")


# --------------------------------------------------------------------------- HTTP + cache
def fetch_json(url, params, ttl_days=30, post=False):
    key = hashlib.sha1((url + "?" + urllib.parse.urlencode(sorted(params.items()))).encode()).hexdigest()
    path = os.path.join(CACHE, key[:2], key + ".json")
    if os.path.exists(path) and time.time() - os.path.getmtime(path) < ttl_days * 86400:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    data = urllib.parse.urlencode(params).encode() if post else None
    full = url if post else url + "?" + urllib.parse.urlencode(params)
    delay = 2
    for attempt in range(8):
        req = urllib.request.Request(full, data=data, headers={"User-Agent": UA, "Accept": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=90) as r:
                out = json.load(r)
            break
        except urllib.error.HTTPError as err:
            if err.code not in (429, 500, 502, 503, 504) or attempt == 7:
                raise
            wait = int(err.headers.get("Retry-After") or delay)
            print(f"  HTTP {err.code}, backing off {wait}s", file=sys.stderr)
            time.sleep(wait)
            delay = min(delay * 2, 120)
        except urllib.error.URLError:
            if attempt == 7:
                raise
            time.sleep(delay)
            delay = min(delay * 2, 120)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(out, f)
    time.sleep(0.2)  # be polite even on success
    return out


def wikitext(title):
    """(resolved title, wikitext) for one page, redirects followed."""
    d = fetch_json(WP_API, {"action": "parse", "page": title, "prop": "wikitext", "format": "json",
                            "redirects": 1, "formatversion": 2})
    if "error" in d:
        raise SystemExit(f"Wikipedia: {title}: {d['error'].get('info')}")
    return d["parse"]["title"], d["parse"]["wikitext"]


def wikitexts(titles):
    """{requested title: wikitext} for many pages (50 per request), redirects followed."""
    out = {}
    titles = list(dict.fromkeys(titles))
    for i in range(0, len(titles), 50):
        chunk = titles[i:i + 50]
        d = fetch_json(WP_API, {"action": "query", "prop": "revisions", "rvprop": "content", "rvslots": "main",
                                "titles": "|".join(chunk), "redirects": 1, "format": "json", "formatversion": 2})
        q = d.get("query", {})
        back = {}
        for n in q.get("normalized", []):
            back[n["to"]] = n["from"]
        for r in q.get("redirects", []):
            back[r["to"]] = back.get(r["from"], r["from"])
        for p in q.get("pages", []):
            src = back.get(p["title"], p["title"])
            if "revisions" in p:
                out[src] = p["revisions"][0]["slots"]["main"]["content"]
    return out


def resolve(titles):
    """{title: {"title", "qid", "desc", "missing", "disambig"}} via the Wikipedia API."""
    out = {}
    titles = [t for t in dict.fromkeys(titles) if t]
    for i in range(0, len(titles), 50):
        chunk = titles[i:i + 50]
        d = fetch_json(WP_API, {"action": "query", "format": "json", "formatversion": 2, "redirects": 1,
                                "prop": "pageprops|description", "ppprop": "wikibase_item|disambiguation",
                                "titles": "|".join(chunk)})
        q = d.get("query", {})
        fwd = {}
        for n in q.get("normalized", []):
            fwd[n["from"]] = n["to"]
        for r in q.get("redirects", []):
            fwd[r["from"]] = r["to"]
        pages = {p["title"]: p for p in q.get("pages", [])}
        for t in chunk:
            cur, seen = t, set()
            while cur in fwd and cur not in seen:
                seen.add(cur)
                cur = fwd[cur]
            p = pages.get(cur, {"missing": True})
            pp = p.get("pageprops", {})
            out[t] = {"title": cur, "qid": pp.get("wikibase_item"), "desc": p.get("description", ""),
                      "missing": bool(p.get("missing")), "disambig": "disambiguation" in pp}
    return out


def sitelink_counts(qids):
    out = {}
    qids = [q for q in dict.fromkeys(qids) if q]
    for i in range(0, len(qids), 50):
        d = fetch_json(WD_API, {"action": "wbgetentities", "ids": "|".join(qids[i:i + 50]), "props": "sitelinks",
                                "format": "json"})
        for q, e in d.get("entities", {}).items():
            out[q] = len(e.get("sitelinks", {}))
    return out


def sparql(query):
    d = fetch_json(WDQS, {"query": query, "format": "json"}, post=True)
    time.sleep(5)  # WDQS throttles hard; leave room between queries
    return d["results"]["bindings"]


# --------------------------------------------------------------------------- entities
def load_json(path, default=None):
    if not os.path.exists(path):
        return default
    with open(path, encoding="utf-8") as f:
        return json.load(f)


class Index:
    def __init__(self):
        self.entities = {e["id"]: e for e in load_json(os.path.join(SEED, "entities.json"), [])}
        for e in load_json(os.path.join(HERE, "entities_extra.json"), []):
            self.entities.setdefault(e["id"], e)
        self.by_qid = {e["wikidataId"]: e["id"] for e in self.entities.values() if e.get("wikidataId")}
        self.by_name = {}
        for e in self.entities.values():
            self.by_name.setdefault((e["kind"], normalize(e["canonicalName"])), []).append(e["id"])
        self.aliases = {}
        for a in load_json(os.path.join(SEED, "aliases.json"), []) + load_json(os.path.join(HERE, "aliases_extra.json"), []):
            self.aliases.setdefault(a["entityId"], []).append(a["alias"])
        self.by_alias = {}
        for eid, als in self.aliases.items():
            k = eid.split(":")[0]
            for al in als:
                self.by_alias.setdefault((k, normalize(al)), set()).add(eid)


SL_FIT = {"player": (-0.2797, 1.2054), "manager": (-0.3224, 1.2887), "club": (-0.1379, 1.0696),
          "country": (-0.3224, 1.2887), "competition": (-0.3224, 1.2887)}


def popularity_estimate(sitelinks, kind):
    """Same scale as the ETL (data/etl/README.md): sitelinks-only fallback fit."""
    x_sl = min(1.0, max(0.0, math.log(max(sitelinks, 1)) / math.log(250)))
    a, b = SL_FIT.get(kind, SL_FIT["player"])
    x_pv = min(1.0, max(0.0, a + b * x_sl))
    x = 0.75 * x_pv + 0.25 * x_sl
    return int(round(10000 * x ** 3))


def display_name(title):
    return re.sub(r"\s*\([^)]*\)\s*$", "", title).strip()


def map_titles(titles, kind, idx, review):
    """Resolve Wikipedia titles to entity ids. Returns (answers, new_entities)."""
    info = resolve(titles)
    answers, new, pending = [], [], []
    for t in titles:
        r = info.get(t)
        if not r or r["missing"]:
            review.append(f"MISSING page: {t}")
            continue
        if r["disambig"]:
            review.append(f"DISAMBIG page: {t}")
            continue
        q = r["qid"]
        if q and q in idx.by_qid:
            answers.append(idx.by_qid[q])
            continue
        pending.append((t, r))
    counts = sitelink_counts([r["qid"] for _, r in pending])
    taken = set(idx.entities)
    seen_qid = {}
    for t, r in pending:
        if r["qid"] and r["qid"] in seen_qid:
            answers.append(seen_qid[r["qid"]])  # two titles (redirects) for the same item
            continue
        name = display_name(r["title"])
        if kind == "club":
            name = re.sub(r"\s+(F\.C\.|A\.F\.C\.|FC|AFC|W\.F\.C\.)$", "", name)
        base = f"{kind}:{slugify(name)}"
        eid = base
        if eid in taken:
            m = re.search(r"born (\d{4})", r["title"])
            eid = f"{base}-{m.group(1)}" if m else f"{base}-{(r['qid'] or 'x').lower()}"
        taken.add(eid)
        row = {"id": eid, "kind": kind, "canonicalName": name, "wikidataId": r["qid"],
               "popularity": popularity_estimate(counts.get(r["qid"], 1), kind), "enwiki": r["title"]}
        new.append(row)
        answers.append(eid)
        if r["qid"]:
            seen_qid[r["qid"]] = eid
        review.append(f"NEW entity {eid} ({r['desc']}) pop={row['popularity']} sitelinks={counts.get(r['qid'])}")
    seen, uniq = set(), []
    for a in answers:
        if a not in seen:
            seen.add(a)
            uniq.append(a)
    return uniq, new


def write_draft(args, answers, new_entities, review, sources, notes, method, kind_hint=None):
    os.makedirs(DRAFTS, exist_ok=True)
    draft = {
        "id": args.id,
        "text": args.text or f"Name a … ({args.id})",
        "category": args.category or args.template,
        "difficulty": args.difficulty,
        "createdAt": TODAY + "T00:00:00Z",
        "asOf": TODAY,
        "method": method,
        "sources": sources + (args.source or []),
        "notes": notes,
        "answers": [[a, 1] for a in answers],
        "_new_entities": new_entities,
        "_review": review,
    }
    path = os.path.join(DRAFTS, args.id + ".json")
    with open(path, "w", encoding="utf-8") as f:
        f.write(render_bank(draft))
    print(f"draft: {os.path.relpath(path, ROOT)}  ({len(answers)} answers, {len(new_entities)} new entities, "
          f"{len(review)} review notes)")
    for r in review:
        print("  -", r)


def render_bank(p):
    """Bank style: pretty header, one answer per line."""
    head = {k: v for k, v in p.items() if k != "answers" and not k.startswith("_")}
    lines = ["{"]
    for k, v in head.items():
        lines.append(f"  {json.dumps(k)}: {json.dumps(v, ensure_ascii=False)},")
    lines.append('  "answers": [')
    lines.append(",\n".join(f"    {json.dumps(a, ensure_ascii=False)}" for a in p["answers"]))
    extra = [k for k in p if k.startswith("_")]
    lines.append("  ]" + ("," if extra else ""))
    for i, k in enumerate(extra):
        lines.append(f"  {json.dumps(k)}: {json.dumps(p[k], ensure_ascii=False, indent=2)}"
                     + ("," if i < len(extra) - 1 else ""))
    lines.append("}")
    return "\n".join(lines) + "\n"


# --------------------------------------------------------------------------- wikitext helpers
LINK_RE = re.compile(r"\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]")


def section(text, heading):
    """Body of the first section whose heading matches `heading` (case-insensitive, any level)."""
    lines = text.split("\n")
    for i, ln in enumerate(lines):
        m = re.match(r"^(=+)\s*(.*?)\s*\1\s*$", ln)
        if m and normalize(re.sub(r"\[\[|\]\]", "", m.group(2))) == normalize(heading):
            level = len(m.group(1))
            body = []
            for ln2 in lines[i + 1:]:
                m2 = re.match(r"^(=+)[^=].*?\1\s*$", ln2)
                if m2 and len(m2.group(1)) <= level:
                    break
                body.append(ln2)
            return "\n".join(body)
    return None


def template_param(text, name):
    """Value of |name= inside a template call (up to the next |param= at line start or }})."""
    m = re.search(r"\|\s*" + re.escape(name) + r"\s*=(.*?)(?=\n\s*\|\s*[\w ]+\s*=|\n\}\})", text, re.S)
    return m.group(1) if m else ""


def balanced_template(text, start):
    """Text of the {{...}} template starting at index `start` (nested braces respected)."""
    depth, i = 0, start
    while i < len(text) - 1:
        two = text[i:i + 2]
        if two == "{{":
            depth += 1
            i += 2
            continue
        if two == "}}":
            depth -= 1
            i += 2
            if depth == 0:
                return text[start:i]
            continue
        i += 1
    return text[start:]


def split_params(tpl):
    """Top-level |-separated parts of a template body (pipes inside [[ ]] / {{ }} ignored)."""
    body = tpl[2:-2]
    parts, cur, depth_c, depth_l, i = [], [], 0, 0, 0
    while i < len(body):
        two = body[i:i + 2]
        if two == "{{":
            depth_c += 1; cur.append(two); i += 2; continue
        if two == "}}":
            depth_c -= 1; cur.append(two); i += 2; continue
        if two == "[[":
            depth_l += 1; cur.append(two); i += 2; continue
        if two == "]]":
            depth_l -= 1; cur.append(two); i += 2; continue
        if body[i] == "|" and depth_c == 0 and depth_l == 0:
            parts.append("".join(cur)); cur = []; i += 1; continue
        cur.append(body[i]); i += 1
    parts.append("".join(cur))
    return parts


def infobox_params(text):
    m = re.search(r"\{\{\s*Infobox football (biography|official)", text, re.I) or re.search(r"\{\{\s*Infobox", text, re.I)
    if not m:
        return {}
    out = {}
    for part in split_params(balanced_template(text, m.start()))[1:]:
        if "=" in part:
            k, v = part.split("=", 1)
            out[k.strip().lower().replace(" ", "_")] = re.sub(r"<!--.*?-->", "", v, flags=re.S).strip()
    return out


# --------------------------------------------------------------------------- templates
def name_title(v):
    """Article title from a squad 'name=' value: [[Link|Text]] or {{sortname|First|Last|Link|dab=...}}."""
    sm = re.search(r"\{\{\s*sortname", v, re.I)
    if sm:
        parts = split_params(balanced_template(v, sm.start()))[1:]
        pos = [x.strip() for x in parts if "=" not in x]
        named = dict(x.split("=", 1) for x in parts if "=" in x)
        if len(pos) >= 3 and pos[2] and not pos[2].startswith("nolink"):
            return pos[2]
        if named.get("nolink"):
            return None
        base = " ".join(pos[:2]).strip()
        dab = named.get("dab", "").strip()
        return f"{base} ({dab})" if dab else base
    lm = LINK_RE.search(v)
    return lm.group(1).strip() if lm else None


def t_squad(args, idx):
    _, text = wikitext(args.page)
    body = section(text, args.section)
    if body is None:
        raise SystemExit(f"no section {args.section!r} on {args.page}")
    titles = []
    for m in re.finditer(r"\{\{\s*(nat fs g player|nat fs player|national football squad player|fs player)\b", body, re.I):
        params = {}
        for part in split_params(balanced_template(body, m.start()))[1:]:
            if "=" in part:
                k, v = part.split("=", 1)
                params[k.strip().lower()] = v.strip()
        t = name_title(params.get("name", ""))
        if t:
            titles.append(t)
    review = []
    if not titles:
        review.append("no players parsed: check the section format")
    coach = re.search(r"(?:Head coach|Manager|Coach)\s*:\s*(.*)", body)
    if coach:
        review.append(f"coach line (not included): {coach.group(1)[:80]}")
    answers, new = map_titles(titles, "player", idx, review)
    url = "https://en.wikipedia.org/wiki/" + urllib.parse.quote(args.page.replace(" ", "_")) + "#" + \
        urllib.parse.quote(args.section.replace(" ", "_"))
    write_draft(args, answers, new, review, [url],
                f"Squad list parsed from '{args.page}' section '{args.section}' ({len(titles)} players).",
                "wikipedia")


def category_members(cat):
    out, cont = [], {}
    while True:
        params = {"action": "query", "list": "categorymembers", "cmtitle": "Category:" + cat, "cmlimit": 500,
                  "cmnamespace": 0, "format": "json", "formatversion": 2}
        params.update(cont)
        d = fetch_json(WP_API, params)
        out += [m["title"] for m in d.get("query", {}).get("categorymembers", [])]
        if "continue" not in d:
            return out
        cont = {"cmcontinue": d["continue"]["cmcontinue"]}


def club_variants(club_title):
    """Titles that count as the club itself (the article + every redirect to it)."""
    d = fetch_json(WP_API, {"action": "query", "titles": club_title, "redirects": 1, "prop": "redirects",
                            "rdlimit": 500, "rdnamespace": 0, "format": "json", "formatversion": 2})
    pages = d["query"]["pages"]
    names = {club_title}
    for p in pages:
        names.add(p["title"])
        names.update(r["title"] for r in p.get("redirects", []))
    return {normalize(n) for n in names}


def senior_spells(text, variants, role="player"):
    """[(caps, raw line)] of senior club spells (or manager spells) whose link target is the club."""
    params = infobox_params(text)
    spells = []
    prefix = "clubs" if role == "player" else "manager_clubs"
    for k, v in params.items():
        m = re.fullmatch(prefix + r"(\d+)", k)
        if not m:
            continue
        targets = [normalize(t) for t in LINK_RE.findall(v)]
        plain = normalize(re.sub(r"<[^>]*>|\{\{[^}]*\}\}", "", v))
        if not any(t in variants for t in targets) and not (not targets and plain in variants):
            continue
        caps = params.get(("caps" if role == "player" else "manager_years") + m.group(1), "")
        spells.append((caps, v))
    return spells


def t_overlap(args, idx):
    review = []
    va, vb = club_variants(args.a), club_variants(args.b)
    ca = set(category_members(args.cat_a or display_name(args.a) + " players"))
    cb = set(category_members(args.cat_b or display_name(args.b) + " players"))
    if not ca or not cb:
        review.append(f"empty category: {len(ca)} / {len(cb)} members; pass --cat-a/--cat-b")
    cands = ca & cb
    # ETL stints (Wikidata P54) as a second candidate source
    if os.path.exists(STINTS):
        ra, rb = resolve([args.a, args.b]).values()
        ida, idb = idx.by_qid.get(ra["qid"]), idx.by_qid.get(rb["qid"])
        if ida and idb:
            pa, pb = set(), set()
            for person, team, role, *_ in load_json(STINTS):
                if role == "player" and team == ida:
                    pa.add(person)
                elif role == "player" and team == idb:
                    pb.add(person)
            both = pa & pb
            qids = {idx.entities[p].get("wikidataId") for p in both}
            known = {r["qid"] for r in resolve(sorted(cands)).values()}
            extra = [q for q in qids if q and q not in known]
            if extra:
                d = {}
                for i in range(0, len(extra), 50):
                    d.update(fetch_json(WD_API, {"action": "wbgetentities", "ids": "|".join(extra[i:i + 50]),
                                                 "props": "sitelinks", "sitefilter": "enwiki",
                                                 "format": "json"}).get("entities", {}))
                for q, e in d.items():
                    t = e.get("sitelinks", {}).get("enwiki", {}).get("title")
                    if t:
                        cands.add(t)
                        review.append(f"candidate from ETL stints only (not in both categories): {t}")
    texts = wikitexts(sorted(cands))
    keep = []
    for t in sorted(cands):
        text = texts.get(t)
        if not text:
            review.append(f"no wikitext: {t}")
            continue
        if not any(k.startswith("clubs") for k in infobox_params(text)):
            keep.append(t)
            review.append(f"NO INFOBOX club list, kept - CHECK BY HAND: {t}")
            continue
        sa, sb = senior_spells(text, va), senior_spells(text, vb)

        def ok(spells):
            good = [s for s in spells if "guest" not in s[1].lower() and normalize(s[0]) not in ("0", "0 0")
                    and not re.search(r"\b(b team|reserves?|youth|primavera|u-?1\d|u-?2[0-3]|under-\d+|ii)\b",
                                      normalize(re.sub(r"\[\[[^\]]*\]\]", "", s[1])))]
            return good
        ga, gb = ok(sa), ok(sb)
        if ga and gb:
            keep.append(t)
            for caps, line in ga + gb:
                if not re.search(r"\d", caps):
                    review.append(f"KEPT but caps unknown ({caps!r}): {t}: {line[:60]}")
        else:
            why = []
            for lab, s, g in (("A", sa, ga), ("B", sb, gb)):
                if not s:
                    why.append(f"no senior {lab} spell")
                elif not g:
                    why.append(f"{lab} only guest/reserve/ZERO-CAPS: {s[0][1][:50]} caps={s[0][0]!r}")
            review.append(f"EXCLUDED {t}: {'; '.join(why)}")
    answers, new = map_titles(keep, "player", idx, review)
    write_draft(args, answers, new, review,
                ["https://en.wikipedia.org/wiki/Category:" + urllib.parse.quote((args.cat_a or display_name(args.a) + " players").replace(" ", "_")),
                 "https://en.wikipedia.org/wiki/Category:" + urllib.parse.quote((args.cat_b or display_name(args.b) + " players").replace(" ", "_"))],
                f"Candidates: Wikipedia category intersection ({len(ca & cb)}) + ETL stints. Kept only players whose "
                f"infobox lists a senior spell (clubsN, incl. loans) at both clubs with caps > 0; youth-only, "
                f"reserve/B-team, wartime guest and 0-appearance spells excluded ({len(keep)} kept).",
                "wikipedia")


def t_managers(args, idx):
    review = []
    v = club_variants(args.club)
    cands = category_members(args.cat or display_name(args.club) + " managers")
    texts = wikitexts(cands)
    keep = []
    for t in cands:
        text = texts.get(t, "")
        spells = senior_spells(text, v, role="manager")
        if not spells:
            review.append(f"EXCLUDED {t}: no manager_clubsN entry for the club")
            continue
        if any("caretaker" in s[1].lower() or "interim" in s[1].lower() for s in spells):
            review.append(f"caretaker/interim spell: {t}")
        keep.append(t)
    answers, new = map_titles(keep, "manager", idx, review)
    write_draft(args, answers, new, review,
                ["https://en.wikipedia.org/wiki/Category:" + urllib.parse.quote((args.cat or display_name(args.club) + " managers").replace(" ", "_"))],
                "Category members with a manager_clubsN infobox entry for the club. Check against the club's "
                "'List of … managers' page and decide on caretakers.", "wikipedia")


CODE_NAMES = {"ENG": "England", "BRA": "Brazil", "ARG": "Argentina", "GER": "Germany", "FRG": "West Germany", "FRA": "France",
              "ITA": "Italy", "ESP": "Spain", "NED": "Netherlands", "POR": "Portugal", "USA": "United States", "URU": "Uruguay",
              "MEX": "Mexico", "BEL": "Belgium", "CRO": "Croatia", "SCO": "Scotland", "KOR": "South Korea", "JPN": "Japan"}

WC_YEARS = [1930, 1934, 1938, 1950, 1954, 1958, 1962, 1966, 1970, 1974, 1978, 1982, 1986, 1990, 1994, 1998,
            2002, 2006, 2010, 2014, 2018, 2022, 2026]


def goalscorer_lines(text):
    body = section(text, "Goalscorers") or section(text, "Goal scorers") or ""
    if not re.search(r"\{\{\s*(fbicon|flagicon)", body, re.I):
        return None
    body = re.split(r";\s*Own goals?", body, flags=re.I)[0]
    return body


def t_wc_scorers(args, idx):
    codes = {c.upper() for c in args.codes.split(",")}
    review, titles, sources = [], [], []
    years = WC_YEARS if not args.women else [1991, 1995, 1999, 2003, 2007, 2011, 2015, 2019, 2023]
    for y in years:
        page = f"{y} FIFA {'Women' + chr(39) + 's ' if args.women else ''}World Cup"
        _, text = wikitext(page)
        body = goalscorer_lines(text)
        src = page
        if body is None:
            for alt in (f"{page} statistics", f"{page} knockout stage"):
                try:
                    _, t2 = wikitext(alt)
                except SystemExit:
                    continue
                body = goalscorer_lines(t2)
                if body is not None:
                    src = alt
                    break
        if body is None:
            # Newer articles use {{Goalscorers}} filled from a data module: read the rendered HTML.
            names = [CODE_NAMES.get(c, c) for c in codes]
            html = ""
            for heading in ("Goalscorers", "Goal scorers"):
                try:
                    html = section_html(page, heading)
                    break
                except SystemExit:
                    continue
            found = 0
            for li in re.findall(r"<li>(.*?)</li>", html, re.S):
                if "against" in li:
                    continue  # own goal
                links = [urllib.parse.unquote(t).replace("_", " ") for t in re.findall(r'<a href="/wiki/([^"#?]+)"', li)]
                if len(links) >= 2 and any(normalize(links[0]).startswith(normalize(n) + " ") for n in names):
                    titles.append(links[1])
                    found += 1
            if html:
                sources.append("https://en.wikipedia.org/wiki/" + urllib.parse.quote(page.replace(" ", "_")) + "#Goalscorers")
                review.append(f"{y}: read from rendered HTML ({found} scorers for {names})")
            else:
                review.append(f"{y}: no goalscorer list found - check by hand")
            continue
        sources.append("https://en.wikipedia.org/wiki/" + urllib.parse.quote(src.replace(" ", "_")) + "#Goalscorers")
        for ln in body.split("\n"):
            m = re.search(r"\{\{\s*(?:fbicon|flagicon|fb)\s*\|\s*([A-Za-z]{3})", ln, re.I)
            if m and m.group(1).upper() in codes:
                lm = LINK_RE.search(ln[m.end():])
                if lm:
                    titles.append(lm.group(1).strip())
    titles = list(dict.fromkeys(titles))
    answers, new = map_titles(titles, "player", idx, review)
    write_draft(args, answers, new, review, sources,
                f"Goalscorer lists of every {'Women' + chr(39) + 's ' if args.women else ''}World Cup for codes "
                f"{sorted(codes)}; own goals and shoot-outs excluded.", "wikipedia")


def t_final_scorers(args, idx):
    pages = [ln.strip() for ln in open(args.pages_file, encoding="utf-8") if ln.strip() and not ln.startswith("#")]
    review, titles, sources = [], [], []
    for page in pages:
        _, text = wikitext(page)
        boxes = re.findall(r"\{\{\s*(?:#invoke:)?Football ?box(.*?)\n\}\}", text, re.S | re.I)
        if not boxes:
            review.append(f"{page}: no Football box")
            continue
        sources.append("https://en.wikipedia.org/wiki/" + urllib.parse.quote(page.replace(" ", "_")))
        if len(boxes) > 1:
            review.append(f"{page}: {len(boxes)} football boxes (replay / legs?) - all parsed; check")
        for side, box in [(sd, b + "\n}}") for b in boxes for sd in ("goals1", "goals2")]:
            val = template_param(box, side)
            for item in re.split(r"\n|<br\s*/?>|(?<=\}\})\s*(?=\[\[)", val):
                if not item.strip():
                    continue
                if re.search(r"pen ?miss|missed", item, re.I):
                    review.append(f"{page}: missed penalty skipped: {item.strip()[:60]}")
                    continue
                if re.search(r"o\.?g\.?\b|own goal", item, re.I):
                    review.append(f"{page}: own goal skipped: {item.strip()[:60]}")
                    continue
                lm = LINK_RE.search(item)
                if lm:
                    titles.append(lm.group(1).strip())
                elif re.search(r"\w", re.sub(r"\{\{[^}]*\}\}", "", item)):
                    review.append(f"{page}: unlinked scorer {item.strip()[:60]}")
    titles = list(dict.fromkeys(titles))
    answers, new = map_titles(titles, "player", idx, review)
    write_draft(args, answers, new, review, sources,
                "Scorers parsed from each final's Football box (goals1/goals2); own goals and penalty "
                "shoot-outs excluded.", "wikipedia")


def t_winners(args, idx):
    rows = sparql(f"""SELECT DISTINCT ?winner ?article WHERE {{
      ?season wdt:P3450 wd:{args.competition}; wdt:P1346 ?winner .
      ?article schema:about ?winner; schema:isPartOf <https://en.wikipedia.org/> .
    }}""")
    titles = [urllib.parse.unquote(r["article"]["value"].rsplit("/", 1)[1]).replace("_", " ") for r in rows]
    review = ["Wikidata P1346 may include non-club winners (top scorers, managers): check each row",
              "Check the latest edition and the list page's 'by club' table"]
    answers, new = map_titles(titles, args.kind, idx, review)
    write_draft(args, answers, new, review, [f"https://www.wikidata.org/wiki/{args.competition}"],
                "Winners from Wikidata season items (P3450/P1346).", "wikidata")


def t_nations(args, idx):
    rows = sparql(f"""SELECT DISTINCT ?team ?teamLabel WHERE {{
      ?ed wdt:P3450 wd:{args.tournament}; wdt:P1923 ?team .
      SERVICE wikibase:label {{ bd:serviceParam wikibase:language "en". }}
    }}""")
    review, answers = [], []
    for r in rows:
        label = re.sub(r"\s+(women's |men's )?national (association )?football team$", "",
                       r["teamLabel"]["value"], flags=re.I)
        hit = idx.by_name.get(("country", normalize(label))) or sorted(idx.by_alias.get(("country", normalize(label)), []))
        if hit:
            answers.append(hit[0])
        else:
            review.append(f"UNMAPPED team: {r['teamLabel']['value']}")
    answers = list(dict.fromkeys(answers))
    write_draft(args, answers, [], review, [f"https://www.wikidata.org/wiki/{args.tournament}"],
                "Participants (P1923) of every edition (P3450). Check against the Wikipedia appearances table.",
                "wikidata")


NT_SUFFIX = re.compile(r"\s+(women's |men's )?(national )?(association |amateur |olympic |under-\d+ )?(football|soccer)( national)? team.*$", re.I)


def country_for(title, idx):
    """country:<id> for a national-team or country article title, or None."""
    name = NT_SUFFIX.sub("", display_name(title)) if "team" in title.lower() else display_name(title)
    k = ("country", normalize(name))
    hit = idx.by_name.get(k) or sorted(idx.by_alias.get(k, []))
    return hit[0] if hit else None


KIND_DESC = {
    "player": re.compile(r"foot ?baller|soccer|football|goalkeeper|striker|midfielder|defender", re.I),
    "manager": re.compile(r"foot ?baller|soccer|football|manager|coach", re.I),
    "club": re.compile(r"(football|soccer|futbol|fútbol) club|association football (club|team)|football team|sports club|soccer team|multi-sport|club", re.I),
}


def section_html(page, heading=None):
    d = fetch_json(WP_API, {"action": "parse", "page": page, "prop": "sections", "format": "json",
                            "redirects": 1, "formatversion": 2})
    if "error" in d:
        raise SystemExit(f"Wikipedia: {page}: {d['error'].get('info')}")
    params = {"action": "parse", "page": page, "prop": "text", "format": "json", "redirects": 1,
              "formatversion": 2, "disablelimitreport": 1}
    if heading:
        secs = [s for s in d["parse"]["sections"] if normalize(re.sub(r"<[^>]+>", "", s["line"])) == normalize(heading)]
        if not secs:
            raise SystemExit(f"no section {heading!r}; sections: " +
                             ", ".join(re.sub(r"<[^>]+>", "", s["line"]) for s in d["parse"]["sections"]))
        params["section"] = secs[0]["index"]
    return fetch_json(WP_API, params)["parse"]["text"]


HREF_RE = re.compile(r'<a href="/wiki/([^"#?]+)[^"]*"[^>]*>')


def html_links(html, column=None):
    if column is None:
        chunks = [re.sub(r"<sup.*?</sup>", "", html, flags=re.S)]
    html = re.split(r'<div[^>]*class="[^"]*navbox', html)[0]
    html = re.split(r'<div class="reflist|<ol class="references', html)[0]
    if column is None:
        chunks = [re.sub(r"<sup.*?</sup>", "", html, flags=re.S)]
    else:
        chunks = []
        for tr in re.findall(r"<tr.*?</tr>", html, re.S):
            cells = re.findall(r"<t[dh][^>]*>(.*?)(?=<t[dh][ >]|</tr>)", tr, re.S)
            if len(cells) > column:
                chunks.append(re.sub(r"<sup.*?</sup>", "", cells[column], flags=re.S))
    out = []
    for ch in chunks:
        for m in HREF_RE.finditer(ch):
            t = urllib.parse.unquote(m.group(1)).replace("_", " ")
            if ":" in t.split(" ")[0] and not t.startswith("Ronaldo"):
                continue  # File:, Category:, Template: ...
            out.append(t)
    return list(dict.fromkeys(out))


def t_links(args, idx):
    """Every link in a section (or one table column) of a list page, filtered to one kind."""
    review, titles, answers = [], [], []
    for sec in (args.section or [None]):
        html = section_html(args.page, sec)
        titles += html_links(html, args.column)
    titles = list(dict.fromkeys(titles))
    if args.kind == "country":
        for t in titles:
            if re.search(r"national (football|soccer) team|football team$", t) or args.loose:
                c = country_for(t, idx)
                if c:
                    answers.append(c)
                elif re.search(r"national (football|soccer) team", t):
                    review.append(f"UNMAPPED national team: {t}")
        answers = list(dict.fromkeys(answers))
        new = []
    else:
        info = resolve(titles)
        keep = []
        kinds = {"player": ("player", "manager"), "manager": ("player", "manager"), "club": ("club",)}[args.kind]
        for t in titles:
            r = info.get(t) or {}
            if r.get("missing") or r.get("disambig") or re.match(r"^\d{4}", t):
                continue
            known = idx.by_qid.get(r.get("qid"))
            desc = r.get("desc", "")
            if known:
                if known.split(":")[0] in kinds:
                    keep.append(t)
            elif KIND_DESC[args.kind].search(desc) and not re.search(
                    r"national|season|league\b|cup\b|tournament|stadium|award|trophy|ceremony|prize|list of|competition", desc, re.I):
                keep.append(t)
            elif not desc:
                review.append(f"no description, NOT kept: {t}")
        answers, new = map_titles(keep, args.kind, idx, review)
    url = "https://en.wikipedia.org/wiki/" + urllib.parse.quote(args.page.replace(" ", "_"))
    write_draft(args, answers, new, review, [url],
                f"Links of kind {args.kind} from '{args.page}'"
                + (f" sections {args.section}" if args.section else "")
                + (f" column {args.column}" if args.column is not None else "") + ". Prune by hand.", "wikipedia")


def t_career(args, idx):
    """Clubs (and national teams) from one or more people's infobox: senior clubsN, or manager_clubsN."""
    review, club_titles, nt_titles = [], [], []
    prefix = "clubs" if args.role == "player" else "manager_clubs"
    for person in args.person:
        title, text = wikitext(person)
        params = infobox_params(text)
        keys = sorted((k for k in params if re.fullmatch(prefix + r"\d+", k)), key=lambda k: int(re.sub(r"\D", "", k)))
        if not keys:
            review.append(f"{title}: no {prefix}N in infobox")
        for k in keys:
            v = params[k]
            links = LINK_RE.findall(v)
            if not links:
                review.append(f"{title} {k}: unlinked entry {v[:60]!r}")
                continue
            t = links[0].strip()
            low = v.lower()
            if re.search(r"\b(youth|reserves?|b team|u-?\d\d|under-\d+|olympic|assistant)\b", low) or re.search(r"\b(B|C|II|Castilla|Atlètic|Primavera)\]\]", v):
                review.append(f"{title} {k}: skipped reserve/youth {v[:60]!r}")
                continue
            if "caretaker" in low or "interim" in low:
                review.append(f"{title} {k}: caretaker/interim spell kept {v[:60]!r}")
            (nt_titles if re.search(r"national (football|soccer|under)", t, re.I) else club_titles).append(t)
        if args.role == "player" and args.national:
            for k in sorted(k for k in params if re.fullmatch(r"nationalteam\d+", k)):
                lk = LINK_RE.findall(params[k])
                if lk and not re.search(r"U-?\d\d|under|olympic|B\b", params[k], re.I):
                    nt_titles.append(lk[0])
    club_titles = list(dict.fromkeys(club_titles))
    answers, new = map_titles(club_titles, "club", idx, review)
    for t in dict.fromkeys(nt_titles):
        c = country_for(t, idx)
        if c:
            answers.append(c)
        else:
            review.append(f"UNMAPPED national team: {t}")
    answers = list(dict.fromkeys(answers))
    write_draft(args, answers, new, review,
                ["https://en.wikipedia.org/wiki/" + urllib.parse.quote(p.replace(" ", "_")) for p in args.person],
                f"{'Senior clubs' if args.role == 'player' else 'Teams managed'} from the infobox of {', '.join(args.person)} "
                f"(youth/reserve spells skipped; loans and caretaker spells kept). Check the current club.", "wikipedia")


def t_lineup(args, idx):
    """Players who appeared for one team in a match: starting XI + substitutes with {{subon}}, from the line-up tables."""
    _, text = wikitext(args.page)
    row_re = re.compile(r"^\|\s*([A-Z]{2,3})\s*\|\|\s*'''\d+'''\s*\|\|(.*)$")
    blocks, cur = [], []
    for ln in text.split("\n"):
        m = row_re.match(ln.strip())
        if m:
            cur.append((m.group(1), m.group(2)))
        elif cur and ln.strip() and not ln.strip().startswith("|-"):
            blocks.append(cur)
            cur = []
    if cur:
        blocks.append(cur)
    blocks = [b for b in blocks if b]
    review = [f"{len(blocks)} line-up blocks found (expected 4: XI, subs, XI, subs)"]
    if len(blocks) < 4:
        review.append("CHECK BY HAND: unexpected line-up layout")
    i = (args.team - 1) * 2
    starters, subs = (blocks[i], blocks[i + 1]) if len(blocks) > i + 1 else (blocks[i] if len(blocks) > i else [], [])
    titles = []
    for pos, rest in starters:
        lm = LINK_RE.search(re.sub(r"\{\{flagicon[^}]*\}\}", "", rest))
        if lm:
            titles.append(lm.group(1).strip())
    used = 0
    for pos, rest in subs:
        if re.search(r"\{\{\s*subon", rest, re.I):
            lm = LINK_RE.search(re.sub(r"\{\{flagicon[^}]*\}\}", "", rest))
            if lm:
                titles.append(lm.group(1).strip())
                used += 1
    review.append(f"{len(starters)} starters + {used} substitutes used")
    answers, new = map_titles(titles, "player", idx, review)
    write_draft(args, answers, new, review, ["https://en.wikipedia.org/wiki/" + urllib.parse.quote(args.page.replace(" ", "_"))],
                f"Starting XI + substitutes used (team {args.team}) from the line-up tables of '{args.page}'.", "wikipedia")


def t_titles(args, idx):
    titles = [ln.split("#")[0].strip() for ln in open(args.file, encoding="utf-8")]
    titles = [t for t in titles if t]
    review = []
    answers, new = map_titles(titles, args.kind, idx, review)
    write_draft(args, answers, new, review, [], "Hand-made title list.", "manual")


# --------------------------------------------------------------------------- promote / aliases
def t_promote(args, _idx):
    path = os.path.join(DRAFTS, args.id + ".json")
    d = load_json(path)
    if d is None:
        raise SystemExit(f"no draft {path}")
    dest = os.path.join(BANK, args.id + ".json")
    if os.path.exists(dest) and not args.force:
        raise SystemExit(f"{dest} exists (use --force)")
    ex_path = os.path.join(HERE, "entities_extra.json")
    extra = load_json(ex_path, [])
    have = {e["id"] for e in extra} | {e["id"] for e in load_json(os.path.join(SEED, "entities.json"), [])}
    added = [e for e in d.get("_new_entities", []) if e["id"] not in have and e["id"] in {a for a, _ in d["answers"]}]
    if added:
        extra += added
        with open(ex_path, "w", encoding="utf-8") as f:
            f.write(json.dumps(extra, ensure_ascii=False, indent=1) + "\n")
    with open(dest, "w", encoding="utf-8") as f:
        f.write(render_bank({k: v for k, v in d.items() if not k.startswith("_")}))
    print(f"promoted {args.id} -> bank ({len(d['answers'])} answers, {len(added)} entities appended)")


PARTICLES = {"de", "da", "do", "dos", "das", "van", "von", "der", "den", "di", "del", "la", "le", "jr", "junior", "el"}


def t_check_aliases(args, idx):
    p = load_json(os.path.join(BANK, args.id + ".json")) or load_json(os.path.join(DRAFTS, args.id + ".json"))
    if p is None:
        raise SystemExit("unknown prompt")
    keys = {}
    for eid, _ in p["answers"]:
        e = idx.entities.get(eid)
        if not e:
            for ne in p.get("_new_entities", []):
                if ne["id"] == eid:
                    e = ne
        if not e:
            print("unknown", eid)
            continue
        names = [e["canonicalName"]] + idx.aliases.get(eid, [])
        ks = set()
        for n in names:
            toks = normalize(n).split()
            ks.add(" ".join(toks))
            for i in range(1, len(toks)):
                if toks[i] not in PARTICLES:
                    ks.add(" ".join(toks[i:]))
        for k in ks:
            keys.setdefault(k, set()).add(eid)
        print(f"{eid:45} {e['canonicalName']:30} aliases={idx.aliases.get(eid, [])}")
    print("\nkeys shared by several answers (typing these is 'ambiguous'):")
    for k, v in sorted(keys.items()):
        if len(v) > 1 and len(k) >= 3:
            print(f"  {k!r}: {sorted(v)}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="template", required=True)

    def common(sp):
        sp.add_argument("--id", required=True)
        sp.add_argument("--text")
        sp.add_argument("--difficulty", type=int, default=3)
        sp.add_argument("--category")
        sp.add_argument("--source", action="append")
        return sp

    s = common(sub.add_parser("squad"))
    s.add_argument("--page", required=True)
    s.add_argument("--section", required=True)
    s = common(sub.add_parser("overlap"))
    s.add_argument("--a", required=True, help="club A's Wikipedia title")
    s.add_argument("--b", required=True)
    s.add_argument("--cat-a")
    s.add_argument("--cat-b")
    s = common(sub.add_parser("managers"))
    s.add_argument("--club", required=True)
    s.add_argument("--cat")
    s = common(sub.add_parser("wc-scorers"))
    s.add_argument("--codes", required=True, help="FIFA codes used in the flag templates, e.g. GER,FRG")
    s.add_argument("--women", action="store_true")
    s = common(sub.add_parser("final-scorers"))
    s.add_argument("--pages-file", required=True)
    s = common(sub.add_parser("winners"))
    s.add_argument("--competition", required=True)
    s.add_argument("--kind", default="club")
    s = common(sub.add_parser("nations"))
    s.add_argument("--tournament", required=True)
    s = common(sub.add_parser("links"))
    s.add_argument("--page", required=True)
    s.add_argument("--section", action="append", help="section heading (repeatable); whole page if omitted")
    s.add_argument("--column", type=int, help="only links in this 0-based table column")
    s.add_argument("--kind", required=True, choices=["player", "club", "country", "manager"])
    s.add_argument("--loose", action="store_true", help="country: also map plain country-article links")
    s = common(sub.add_parser("lineup"))
    s.add_argument("--page", required=True)
    s.add_argument("--team", type=int, default=1, choices=[1, 2], help="1 = first team in the line-up section, 2 = second")
    s = common(sub.add_parser("career"))
    s.add_argument("--person", action="append", required=True, help="Wikipedia title (repeatable: union of several careers)")
    s.add_argument("--role", default="player", choices=["player", "manager"])
    s.add_argument("--national", action="store_true", help="player: also include senior national teams")
    s = common(sub.add_parser("titles"))
    s.add_argument("--file", required=True)
    s.add_argument("--kind", required=True, choices=["player", "club", "country", "manager", "competition"])
    s = sub.add_parser("promote")
    s.add_argument("id")
    s.add_argument("--force", action="store_true")
    s = sub.add_parser("check-aliases")
    s.add_argument("id")
    args = ap.parse_args()
    idx = Index()
    {"squad": t_squad, "overlap": t_overlap, "managers": t_managers, "wc-scorers": t_wc_scorers,
     "final-scorers": t_final_scorers, "winners": t_winners, "nations": t_nations, "titles": t_titles, "links": t_links, "career": t_career, "lineup": t_lineup,
     "promote": t_promote, "check-aliases": t_check_aliases}[args.template](args, idx)


if __name__ == "__main__":
    main()
