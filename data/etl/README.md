# data/etl/

OWNER: Data Engineer agent. A reproducible Python ETL that builds `data/seed/entities.json` and
`data/seed/aliases.json` (format: [`docs/DATA_FORMAT.md`](../../docs/DATA_FORMAT.md)) from Wikidata.

## Run it

```bash
python3 data/etl/build_seed.py             # from the repo root; Python >= 3.9, stdlib only
python3 data/etl/build_seed.py --offline   # rebuild from the download cache only
python3 data/etl/build_seed.py --refresh   # ignore the cache, download everything again
python3 -m pytest data/etl                 # unit tests (pip install -r data/etl/requirements.txt)
```

A cold run sends about 450 SPARQL requests and takes about 15 minutes. Every response is cached in
`data/raw/wikidata/` (gitignored), so later runs work offline and take seconds.

Handy for checking answer sets (this was the M1 "played for A & B" check):

```bash
python3 data/etl/query.py find barcelona
python3 data/etl/query.py both club:fc-barcelona club:real-madrid-cf
python3 data/etl/query.py both club:liverpool-fc --role manager
```

## Pipeline

| Step | Wikidata source |
|---|---|
| Countries | Men's senior national teams (`P31 Q135408445`) with at least 10 sitelinks. Each team becomes kind `country`. The canonical name comes from the team label ("Brazil men's national football team" → "Brazil"), `wikidataId` is the country item (`P1532`), and popularity is the team's sitelink count. |
| Clubs | Every participant (`P1923`) of a season (`P3450`) of the leagues and cups in `config.CLUB_SEASON_SOURCES`. That covers the top five leagues since 1988, the Netherlands, Portugal, Scotland, Turkey, MLS, Brazil, Argentina, Belgium and Russia, every European Cup/UCL participant, plus Europa League, Cup Winners' Cup and Libertadores participants. Notable clubs are added too: at least 35 sitelinks anywhere, or at least 20 in the focus countries. |
| Competitions | The curated QID list `config.COMPETITIONS`: World Cup, Euros, Copa América, UCL, the top leagues, the main cups and so on. |
| Players | Anyone who was a member (`P54`) of an in-scope club or national team. They need at least 15 sitelinks, or at least 9 if they played for a "core" club (top-five league since 1988, or a UCL/European Cup club). |
| Managers | Head coaches (`P286` on the team, or `P6087` on the person, excluding assistant and youth roles) of in-scope teams with at least 5 sitelinks. A person who both played and managed is kind `manager` only when their in-scope coaching years outnumber their playing years (so Zidane is a player and Ferguson is a manager). |
| Popularity | Based on the Wikidata **sitelink count**, a proxy for fame that feeds the rarity prior, mapped onto the seed's **0–10,000** scale: `10000 * (min(sitelinks, 250) / 250) ** 1.5`. So 250 or more sitelinks (Messi, Ronaldo) is 10000, 112 (the Brazil national team) is about 3000, 50 is about 900 and 9 is about 70. The convex curve separates household names from cult answers more than raw sitelinks do. Hand-curated rows in `data/prompts/entities_extra.json` use the same 0–10,000 range. For entities the ETL produces, ETL values replace the hand estimates. |

All thresholds live in [`config.py`](config.py). The P54 download uses a fixed floor
(`STINT_FETCH_MIN_SITELINKS`), so tuning the player thresholds doesn't invalidate the cache.

### Ids

The format is `<kind>:<slug>`, slugified from the display name (`Arsenal F.C.` → `club:arsenal-fc`).
Ids are **never changed once published**. Each ETL entity takes the first match from this list:
1. an id pinned in [`curated/pinned_ids.json`](curated/pinned_ids.json) (QID → id),
2. the id of a pre-existing row with the same `wikidataId`,
3. for pre-existing rows **without** a `wikidataId`: the same-kind entity with the same normalized
   name (or alias) when one candidate dominates,
4. otherwise a fresh slug. When slugs collide, the most popular entity gets the bare slug and the
   others get `-<birth year>`, then `-<qid>` (`player:david-silva`, `player:david-silva-1986`, …).

### Aliases

For each entity:
- Wikidata labels and alt labels (`en`/`mul`; clubs, countries and competitions also take
  `es pt it de fr nl tr` labels), plus nicknames (`P1449`) and birth names (`P1477`) for people.
  Only Latin-script strings are kept. Catalogue inversions ("Messi, Lionel"), bare numbers and
  aliases that normalize to fewer than 2 characters are dropped.
- Club short forms with legal/sport affixes stripped (`Arsenal F.C.` → `Arsenal`,
  `1. FC Köln` → `Köln`).
- German umlaut transliterations (`Özil` → `Oezil`, `München` → `Muenchen`).
- **Surname-only** aliases, built from family names (`P734`) that end the display name. One is
  added only when it is unambiguous in the whole dataset: no other person has that surname, or
  the top holder has at least 4× the sitelinks of the runner-up (`SURNAME_DOMINANCE`). It also
  can't be another entity's name or alias. So "Mbappé" is added, and "Silva" and "Neville" are not.
- Curated nicknames in [`curated/aliases.json`](curated/aliases.json) (CR7, Pep, Zizou, Man Utd,
  …). These may be ambiguous on purpose ("Ronaldo"). Wrong Wikidata aliases are removed with
  [`curated/alias_blocklist.json`](curated/alias_blocklist.json). Confusing labels get a display
  name override in [`curated/display_names.json`](curated/display_names.json) ("Ronaldo" →
  "Ronaldo Nazário"), and the label is kept as an alias.
- When the ETL replaces a pre-existing (hand-curated) `canonicalName`, the old name is kept as an
  alias.
- Each entity is capped at 8 aliases (people) or 14 (teams) to keep the bundle small. Curated
  aliases are never cut by the cap.
- Aliases are deduplicated by `(entityId, normalize(alias))`, and any alias equal to the canonical
  name is dropped. `normalize` in [`textnorm.py`](textnorm.py) is the Python port of
  `lib/normalize.ts`.

## Merge rule (hand-curated rows survive re-runs)

The build **unions** with whatever is already in `data/seed/entities.json` and
`data/seed/aliases.json`. Rows the ETL didn't produce are kept unchanged. For the same id, ETL
fields win (kind, wikidataId, popularity, canonicalName), with one exception: a
`canonicalName` set in `data/prompts/entities_extra.json` is a hand-picked display name, so it
beats the Wikidata label ("Liverpool" rather than "Liverpool F.C."), and the label becomes an
alias. Two optional extra inputs are read when they exist:
- `data/prompts/entities_extra.json` holds entity rows in seed format. Each row may also carry an
  `"aliases": [...]` list.
- `data/prompts/aliases_extra.json` holds alias rows in seed format.

Kept rows whose `wikidataId` is now owned by a different ETL entity lose the `wikidataId`, because
it must stay unique. Aliases of entities that no longer exist are dropped. `--no-merge` rebuilds
from Wikidata plus the extra files only, but still honours pinned ids.

Because of the union, an alias the ETL emitted once stays until someone removes it from
`aliases.json` or blocklists it.

## Outputs

| File | Committed | What |
|---|---|---|
| `data/seed/entities.json`, `data/seed/aliases.json` | yes | Seed data (one compact JSON object per line) |
| `out/ambiguous_aliases.json` | yes | Every normalized alias or name that points to 2 or more entities, most popular first. The matcher must disambiguate these within each prompt's answer set. |
| `out/build_summary.json` | yes | Counts and file sizes from the last build |
| `out/stints.json` | no (regenerate) | `[personId, teamId, "player"\|"manager", startYear, endYear]` for every in-scope stint. This is the relation data behind prompts like "played for A and B". |
| `out/facts.json` | no (regenerate) | Birth year and positions for each person, and the in-scope competitions each club played a season of |

## Sources and licenses

- **Wikidata** (query.wikidata.org SPARQL): CC0. This is the only source fetched. Requests use a
  generic User-Agent (`BallKnowledgeETL/0.1`), are batched, retry with exponential backoff
  (honouring `Retry-After`), pause between calls and are cached.
- Considered but not used yet:
  - **openfootball** (public domain, CC0-style) for match results and winners.
  - **dcaribou/transfermarkt-datasets** for appearances. The code is MIT-licensed, but the data
    comes from scraping Transfermarkt, whose terms forbid commercial reuse. Treat it as unclear
    and don't ship it without review. We do **not** scrape Transfermarkt.
  - Wikipedia pageviews (Wikimedia REST API, CC0 data) as a sharper popularity signal for the
    top N entities.

## Files

`build_seed.py` (entry point) · `fetch.py` (SPARQL queries) · `wikidata.py` (HTTP client and
cache) · `aliases.py` (alias rules, pure functions) · `merge.py` (ids and union) · `textnorm.py`
(normalize/slugify) · `config.py` (scope and thresholds) · `query.py` (ad-hoc queries) ·
`curated/` (hand-maintained pins, nicknames, blocklist) · `test_*.py` (pytest).
