#!/usr/bin/env python3
"""Fill / verify `wikidataId` in data/prompts/entities_extra.json from English Wikipedia titles.

For each entity with an `enwiki` title, asks the Wikipedia API (redirects followed) for the
page's Wikidata item and short description. Prints a review table and flags:
  - MISSING   page does not exist
  - DISAMBIG  title is a disambiguation page
  - CHECK     description doesn't look like the expected kind (footballer / club / country / manager)
  - MISMATCH  an existing wikidataId differs from the resolved one
With --write, fills wikidataId for entities that have none (never overwrites; MISSING/DISAMBIG
entries are left null).

Usage: python3 data/prompts/tools/resolve_qids.py [--write]
Generic User-Agent, no personal information.
"""
import json
import os
import sys
import time
import urllib.parse
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
PATH = os.path.join(HERE, "..", "entities_extra.json")
UA = "BallKnowledgePrompts/0.1 (football trivia prompt builder)"
API = "https://en.wikipedia.org/w/api.php"

KIND_HINTS = {
    "player": ("football", "soccer", "player", "manager", "coach"),
    "manager": ("football", "soccer", "manager", "coach", "player"),
    "club": ("football", "club", "soccer", "association", "team", "sports"),
    "country": ("country", "state", "nation", "kingdom", "island", "republic", "union", "federation",
                "territory", "commonwealth", "constituent", "former"),
}


def query(titles):
    params = {
        "action": "query", "format": "json", "redirects": "1", "prop": "pageprops|description",
        "ppprop": "wikibase_item|disambiguation", "titles": "|".join(titles),
    }
    url = API + "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    for attempt in range(8):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)["query"]
        except urllib.error.HTTPError as err:
            if err.code != 429 or attempt == 7:
                raise
            time.sleep(int(err.headers.get("Retry-After") or 30) + 2)
    raise RuntimeError("unreachable")


def main():
    write = "--write" in sys.argv
    ents = json.load(open(PATH, encoding="utf-8"))
    todo = [e for e in ents if e.get("enwiki")]
    resolved = {}
    for i in range(0, len(todo), 40):
        batch = [e["enwiki"] for e in todo[i:i + 40]]
        q = query(batch)
        mapping = {t: t for t in batch}
        for n in q.get("normalized", []):
            for k, v in mapping.items():
                if v == n["from"]:
                    mapping[k] = n["to"]
        for r in q.get("redirects", []):
            for k, v in mapping.items():
                if v == r["from"]:
                    mapping[k] = r["to"]
        pages = {p["title"]: p for p in q["pages"].values()}
        for t in batch:
            resolved[t] = pages.get(mapping[t])
        time.sleep(3)
    problems = 0
    for e in todo:
        p = resolved.get(e["enwiki"])
        flag = ""
        if not p or "missing" in p:
            flag, qid, desc = "MISSING", None, ""
        else:
            pp = p.get("pageprops", {})
            qid = pp.get("wikibase_item")
            desc = p.get("description", "")
            if "disambiguation" in pp:
                flag = "DISAMBIG"
            elif not any(h in desc.lower() for h in KIND_HINTS[e["kind"]]):
                flag = "CHECK"
            if e.get("wikidataId") and qid and e["wikidataId"] != qid:
                flag = "MISMATCH"
        if flag:
            problems += 1
        print(f"{flag:9}\t{e['id']}\t{e['enwiki']}\t{qid}\t{desc}")
        if write and qid and not e.get("wikidataId") and flag not in ("MISSING", "DISAMBIG"):
            e["wikidataId"] = qid
    if write:
        with open(PATH, "w", encoding="utf-8") as f:
            json.dump(ents, f, ensure_ascii=False, indent=1)
            f.write("\n")
    print(f"# {len(todo)} checked, {problems} flagged", file=sys.stderr)


if __name__ == "__main__":
    main()
