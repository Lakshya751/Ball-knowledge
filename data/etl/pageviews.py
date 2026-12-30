"""English Wikipedia pageviews (Wikimedia Pageviews REST API, CC0 data).

* enwiki titles come from Wikidata sitelinks (SPARQL, cached like every other query).
* Annual views = sum of the last 12 complete months, `user` agent type, all access.
* Generic User-Agent, a global rate limit (default 40 req/s over 8 threads, well below the 100 req/s cap),
  retries with exponential backoff, and an on-disk cache in data/raw/pageviews/.
"""
from __future__ import annotations

import datetime as dt
import http.client
import json
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from wikidata import USER_AGENT, Sparql, chunks, values_clause

API = "https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/%s/monthly/%s/%s"


def last_12_months(today: dt.date) -> Tuple[str, str]:
    """('YYYYMM0100', 'YYYYMMDD00') covering the 12 complete months before `today`'s month."""
    first_this = today.replace(day=1)
    end = first_this - dt.timedelta(days=1)  # last day of previous month
    y, m = end.year, end.month - 11
    while m <= 0:
        m += 12
        y -= 1
    return "%04d%02d0100" % (y, m), end.strftime("%Y%m%d") + "00"


def fetch_enwiki_titles(sq: Sparql, qids: List[str], batch: int = 1000) -> Dict[str, str]:
    out: Dict[str, str] = {}
    for i, part in enumerate(chunks(sorted(qids), batch)):
        query = """
SELECT ?item ?title WHERE {
  %s
  ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?title .
}""" % values_clause("item", part)
        for row in sq.query(query, "enwiki-titles-%03d" % i):
            out[row["item"]] = row["title"]
    return out


class _RateLimiter:
    def __init__(self, per_second: float) -> None:
        self.interval = 1.0 / per_second
        self.lock = threading.Lock()
        self.next_at = 0.0

    def wait(self) -> None:
        with self.lock:
            now = time.monotonic()
            at = max(now, self.next_at)
            self.next_at = at + self.interval
        if at > now:
            time.sleep(at - now)


class Pageviews:
    def __init__(self, cache_dir: Path, start: str, end: str, offline: bool = False,
                 per_second: float = 40.0, workers: int = 8, max_retries: int = 2,
                 time_budget_s: float = 600.0) -> None:
        self.time_budget_s = time_budget_s
        self.start, self.end = start, end
        self.offline = offline
        self.workers = workers
        self.max_retries = max_retries
        self.limiter = _RateLimiter(per_second)
        cache_dir.mkdir(parents=True, exist_ok=True)
        self.cache_path = cache_dir / ("enwiki-user-%s-%s.json" % (start, end))
        self.cache: Dict[str, Optional[int]] = (
            json.loads(self.cache_path.read_text("utf-8")) if self.cache_path.exists() else {}
        )
        self.lock = threading.Lock()
        self.requests_made = 0

    def _save(self) -> None:
        tmp = self.cache_path.with_suffix(".tmp")
        with self.lock:
            tmp.write_text(json.dumps(self.cache, ensure_ascii=False, sort_keys=True), "utf-8")
        tmp.replace(self.cache_path)

    def _fetch_one(self, title: str) -> Optional[int]:
        url = API % (urllib.parse.quote(title.replace(" ", "_"), safe=""), self.start, self.end)
        delay = 2.0
        for attempt in range(1, self.max_retries + 1):
            self.limiter.wait()
            self.requests_made += 1
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
            try:
                with urllib.request.urlopen(req, timeout=15) as resp:
                    items = json.loads(resp.read().decode("utf-8")).get("items", [])
                    return int(sum(i.get("views", 0) for i in items))
            except urllib.error.HTTPError as e:
                if e.code == 404:  # no data for this title in the window
                    return 0
                if e.code not in (429, 500, 502, 503, 504):
                    return None
                ra = e.headers.get("Retry-After")
                wait = min(float(ra), 10.0) if ra and ra.isdigit() else delay
            except (urllib.error.URLError, http.client.HTTPException, OSError, ValueError):
                wait = delay
            time.sleep(wait)
            delay = min(delay * 2, 10.0)
        print("  ! pageviews gave up on %r" % title, file=sys.stderr)
        return None

    def annual_views(self, titles: Dict[str, str]) -> Dict[str, int]:
        """QID -> views over the window, for the QIDs whose title could be fetched."""
        todo = [t for t in sorted(set(titles.values())) if t not in self.cache]
        if todo and self.offline:
            print("  ! offline: %d titles without cached pageviews" % len(todo), file=sys.stderr)
            todo = []
        if todo:
            print("  fetching pageviews for %d titles ..." % len(todo), file=sys.stderr, flush=True)
            done = 0
            deadline = time.monotonic() + self.time_budget_s
            with ThreadPoolExecutor(max_workers=self.workers) as pool:
                for part in chunks(todo, 200):
                    results = list(pool.map(self._fetch_one, part))
                    for title, views in zip(part, results):
                        if views is not None:
                            with self.lock:
                                self.cache[title] = views
                    done += len(part)
                    self._save()
                    failed = sum(1 for v in results if v is None)
                    print("    %d/%d (%d failed in batch)" % (done, len(todo), failed), file=sys.stderr, flush=True)
                    if failed > len(part) // 2:
                        # circuit breaker: the API is throttling us; keep what we have and let the
                        # caller fall back to sitelinks. A re-run resumes from the cache.
                        print("  ! pageviews API is refusing requests; stopping early (re-run later to "
                              "resume from the cache)", file=sys.stderr, flush=True)
                        break
                    if time.monotonic() > deadline:
                        print("  ! pageviews time budget (%.0fs) used up; the rest falls back to sitelinks"
                              % self.time_budget_s, file=sys.stderr, flush=True)
                        break
        return {q: self.cache[t] for q, t in titles.items() if self.cache.get(t) is not None}
