"""Minimal, polite Wikidata SPARQL client (stdlib only).

* Generic User-Agent (no personal data).
* Every successful response is cached on disk under data/raw/wikidata/, keyed by a hash of
  the query text, so re-runs are offline and reproducible. Delete the cache (or pass
  --refresh to build_seed.py) to pull fresh data.
* Retries with exponential backoff on 429/5xx/timeouts, honouring Retry-After.
* Sleeps between uncached requests.
"""
from __future__ import annotations

import hashlib
import http.client
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Dict, Iterable, Iterator, List, Optional, Sequence

ENDPOINT = "https://query.wikidata.org/sparql"
USER_AGENT = "BallKnowledgeETL/0.1 (football trivia seed builder; python-urllib)"
ENTITY_PREFIX = "http://www.wikidata.org/entity/"

Row = Dict[str, str]


def qid(uri: str) -> str:
    """'http://www.wikidata.org/entity/Q42' -> 'Q42' (other values pass through)."""
    return uri[len(ENTITY_PREFIX):] if uri.startswith(ENTITY_PREFIX) else uri


def parse_bindings(payload: dict) -> List[Row]:
    """Flatten SPARQL JSON results into {var: value} dicts (entity URIs -> QIDs).

    Literals with a language tag keep it under `<var>__lang`.
    """
    rows: List[Row] = []
    for b in payload.get("results", {}).get("bindings", []):
        row: Row = {}
        for var, cell in b.items():
            value = cell.get("value", "")
            row[var] = qid(value) if cell.get("type") == "uri" else value
            if "xml:lang" in cell:
                row[var + "__lang"] = cell["xml:lang"]
        rows.append(row)
    return rows


def chunks(items: Sequence[str], size: int) -> Iterator[Sequence[str]]:
    for i in range(0, len(items), size):
        yield items[i : i + size]


def values_clause(var: str, qids: Iterable[str]) -> str:
    return "VALUES ?%s { %s }" % (var, " ".join("wd:" + q for q in qids))


class Sparql:
    def __init__(
        self,
        cache_dir: Path,
        refresh: bool = False,
        offline: bool = False,
        pause: float = 1.0,
        max_retries: int = 6,
        timeout: float = 90.0,
    ) -> None:
        self.cache_dir = cache_dir
        self.refresh = refresh
        self.offline = offline
        self.pause = pause
        self.max_retries = max_retries
        self.timeout = timeout
        self.requests_made = 0
        cache_dir.mkdir(parents=True, exist_ok=True)

    def _cache_path(self, name: str, query: str) -> Path:
        digest = hashlib.sha1(query.encode("utf-8")).hexdigest()[:16]
        return self.cache_dir / ("%s-%s.json" % (name, digest))

    def query(self, query: str, name: str = "q") -> List[Row]:
        path = self._cache_path(name, query)
        if path.exists() and not self.refresh:
            return json.loads(path.read_text("utf-8"))
        if self.offline:
            raise RuntimeError("offline mode and no cached result for query %r (%s)" % (name, path))
        payload = self._fetch(query, name)
        rows = parse_bindings(payload)
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(rows, ensure_ascii=False), "utf-8")
        tmp.replace(path)
        return rows

    def _fetch(self, query: str, name: str) -> dict:
        data = urllib.parse.urlencode({"query": query}).encode("utf-8")
        delay = 5.0
        last_err: Optional[BaseException] = None
        for attempt in range(1, self.max_retries + 1):
            if self.requests_made:
                time.sleep(self.pause)
            self.requests_made += 1
            req = urllib.request.Request(
                ENDPOINT,
                data=data,
                headers={
                    "User-Agent": USER_AGENT,
                    "Accept": "application/sparql-results+json",
                    "Content-Type": "application/x-www-form-urlencoded",
                },
            )
            try:
                with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                    return json.loads(resp.read().decode("utf-8"))
            except urllib.error.HTTPError as e:
                last_err = e
                if e.code not in (429, 500, 502, 503, 504):
                    body = e.read().decode("utf-8", "replace")[:500]
                    raise RuntimeError("SPARQL %s failed (HTTP %s): %s" % (name, e.code, body)) from e
                retry_after = e.headers.get("Retry-After")
                wait = float(retry_after) if retry_after and retry_after.isdigit() else delay
            except (urllib.error.URLError, http.client.HTTPException, OSError, ValueError) as e:
                last_err = e
                wait = delay
            print("  ! %s attempt %d failed (%s); retrying in %.0fs" % (name, attempt, last_err, wait),
                  file=sys.stderr)
            time.sleep(wait)
            delay = min(delay * 2, 120.0)
        raise RuntimeError("SPARQL %s failed after %d attempts: %s" % (name, self.max_retries, last_err))
