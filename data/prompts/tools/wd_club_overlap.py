#!/usr/bin/env python3
"""Query Wikidata for association-football players who were members (P54) of two clubs.

Used to *generate candidate lists* for club-overlap prompts. The output is reviewed by hand
and the curated answers are stored in data/prompts/bank/<prompt>.json — this script is never
run at build time.

Usage:
  python3 data/prompts/tools/wd_club_overlap.py Q7156 Q8682 > /tmp/barca_real.tsv

Output: TSV (qid, english label, english wikipedia title, sitelink count), sorted by sitelinks.
Wikidata content is CC0. Uses a generic User-Agent with no personal information.
"""
import json
import sys
import urllib.parse
import urllib.request

ENDPOINT = "https://query.wikidata.org/sparql"
UA = "BallKnowledgePrompts/0.1 (football trivia prompt builder)"

QUERY = """
SELECT DISTINCT ?p ?pLabel ?enwiki ?sl WHERE {
  ?p wdt:P54 wd:%(a)s ; wdt:P54 wd:%(b)s .
  { ?p wdt:P106 wd:Q937857 } UNION { ?p wdt:P413 ?pos } .
  OPTIONAL { ?enw schema:about ?p ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?enwiki }
  OPTIONAL { ?p wikibase:sitelinks ?sl }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
} ORDER BY DESC(?sl)
"""


def run(query: str) -> list:
    url = ENDPOINT + "?" + urllib.parse.urlencode({"query": query, "format": "json"})
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/sparql-results+json"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.load(r)["results"]["bindings"]


def main() -> None:
    a, b = sys.argv[1], sys.argv[2]
    for row in run(QUERY % {"a": a, "b": b}):
        qid = row["p"]["value"].rsplit("/", 1)[-1]
        label = row.get("pLabel", {}).get("value", "")
        enwiki = row.get("enwiki", {}).get("value", "")
        sl = row.get("sl", {}).get("value", "0")
        print(f"{qid}\t{label}\t{enwiki}\t{sl}")


if __name__ == "__main__":
    main()
