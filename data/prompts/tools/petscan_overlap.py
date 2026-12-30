#!/usr/bin/env python3
"""Players in BOTH of two English Wikipedia player categories, via PetScan (category intersection).

Alternative to wd_club_overlap.py when the Wikidata Query Service is rate-limited. Wikipedia's
"<Club> players" categories list everyone with an article who played for the club's first team
(they sometimes include wartime guest players). Output is a candidate list for human review.

Usage:
  python3 data/prompts/tools/petscan_overlap.py "Liverpool F.C. players" "Everton F.C. players"

Output: TSV (qid, article title, article length in bytes as a rough fame signal), sorted by length.
Generic User-Agent, no personal information.
"""
import json
import sys
import urllib.parse
import urllib.request

UA = "BallKnowledgePrompts/0.1 (football trivia prompt builder)"
ENDPOINT = "https://petscan.toolforge.org/"


def main() -> None:
    a, b = sys.argv[1], sys.argv[2]
    params = {"language": "en", "project": "wikipedia", "categories": f"{a}\r\n{b}",
              "combination": "subset", "depth": "0", "format": "json", "doit": "1"}
    url = ENDPOINT + "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=180) as r:
        data = json.load(r)
    rows = data["*"][0]["a"]["*"]
    rows.sort(key=lambda r: -r.get("len", 0))
    for r in rows:
        print(f"{r.get('q') or ''}\t{r['title'].replace('_', ' ')}\t{r.get('len', 0)}")


if __name__ == "__main__":
    main()
