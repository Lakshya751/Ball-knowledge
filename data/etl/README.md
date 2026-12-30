# data/etl/

OWNER: Data Engineer agent. Python ETL (Transfermarkt datasets, Wikidata, Wikipedia page views)
that produces `data/seed/entities.json` and `data/seed/aliases.json` in the format in
`docs/DATA_FORMAT.md`, and optionally loads Postgres.

Add a `requirements.txt` here to enable the Python CI job. Put downloaded raw files in
`data/raw/` (gitignored). Normalization must match `lib/normalize.ts`.
