# data/prompts/ — the prompt bank

OWNER: Question Designer agent. This folder is the source of truth for the daily prompts. It
compiles into `data/seed/prompts.json`, `data/seed/prompt_answers.json` and `data/seed/schedule.json`
(see `docs/DATA_FORMAT.md`).

```
data/prompts/
├── bank/<prompt-id>.json   one file per prompt: wording, difficulty, sources, frozen answer set
├── schedule.json           which 7 prompts run on which date, in order (position 1..7)
├── entities_extra.json     entities the bank needs (union-able with the Data Engineer's ETL)
├── aliases_extra.json      aliases for those entities
├── build.py                validates everything and writes the seed files
├── generate.py             draft generator for reusable templates (see docs/QUESTIONS.md)
├── drafts/                 generator output, gitignored; review before promoting to bank/
└── tools/
    ├── wd_club_overlap.py  Wikidata SPARQL: players who were at club A and club B (candidate lists)
    ├── petscan_overlap.py  same via PetScan (intersection of two enwiki "<Club> players" categories)
    └── resolve_qids.py     fills/verifies wikidataId from English Wikipedia titles
```

Build (Python 3.9+, standard library only):

```sh
python3 data/prompts/build.py            # validate + write data/seed/*
python3 data/prompts/build.py --check    # validate; exit 1 if the seed files are stale
python3 data/prompts/build.py --verbose  # also list aliases that are ambiguous inside a prompt
npm test                                 # tests/seed.test.ts checks referential integrity
```

`build.py` fully rewrites the three files the Question Designer owns. It only **appends** to
`entities.json` / `aliases.json` (entities whose id is missing, aliases whose
`(entityId, normalize(alias))` is new). It never modifies or removes an existing entry. An entity the
ETL already provides wins over the copy in `entities_extra.json`. Note that when it appends, it
re-serializes the file in the one-object-per-line style.

## Bank file format

```json
{
  "id": "euro-winners",
  "text": "Name a country that has won the men's European Championship (the Euros)",
  "category": "euros",
  "difficulty": 2,
  "createdAt": "2026-12-30T00:00:00Z",
  "asOf": "2026-12-30",
  "method": "manual",
  "sources": ["https://en.wikipedia.org/wiki/UEFA_European_Championship"],
  "notes": "Complete through Euro 2024 (next: 2028).",
  "answers": [
    ["country:spain", 1.3],
    ["country:greece", 2]
  ]
}
```

- `answers` is `[entityId, priorWeight]`, and it is the **complete** set of valid answers.
- `priorWeight` multiplies `entity.popularity` to make the day-one prior
  (`mass = (popularity × priorWeight)²`, `share = mass / Σ mass`, see `lib/scoring.ts`).
  Check the result with `python3 data/prompts/build.py --tiers` (all prompts) or
  `build.py --tiers <prompt-id>` (one prompt, per answer). Leave it at `1` unless the prompt
  changes how obvious the answer is. Raise it (1.2–3) for answers that are *more* obvious than
  general fame suggests, like Uruguay for World Cup winners, Sevilla for the Europa League or Alan
  Shearer for PL goals. Lower it (0.2–0.8) for famous entities that are *less* likely for this prompt,
  like Real Madrid for the UEFA Cup or Juventus for the European Cup.
- `method` is `manual`, `wikidata` or `wikidata+manual`. `sources` lists every reference used to
  build or check the set. `notes` records edge-case decisions so reviewers can see why.
- `asOf` is the date the set was last verified.

## Wording rules

1. Start with **"Name a/an …"** and ask for exactly one thing: a country, club, player or manager.
2. Use the common English name of the competition, and the women's/men's qualifier where it matters
   ("the men's World Cup").
3. **Time-bound anything that can change**, by adding "(up to and including 2025/26)" or "(as of
   December 2026)". Leave the time bound out only when the set can't change before the prompt runs
   (closed competitions, or one whose next edition comes after the scheduled date). Write that
   reasoning in `notes`.
4. Keep the text short enough to read in about 2 seconds, with one clause and at most one
   parenthesis.
5. Spell out what counts in the text: "won **or shared**", "**(joint)** top scorer", "**top four**",
   "hosted **or co-hosted**". If the boundary is subtle (Fairs Cup vs. UEFA Cup, pre-Bundesliga
   champions), choose the reading most players will assume and record it in `notes`.
6. No trick questions, and no answer sets smaller than about 8. Rarity only matters when there are
   many valid answers.
7. Use our own wording. Don't copy prompts from other trivia games.

## Difficulty and scheduling

| difficulty | meaning | example |
|---|---|---|
| 1 | Almost everyone gets an answer instantly | World Cup winners, PL clubs |
| 2 | Obvious answers exist, but the long tail is deep | Ballon d'Or winners, FA Cup winners |
| 3 | You need real knowledge to answer within 20s | Germany 2014 squad, PL Golden Boot |
| 4 | Specialist knowledge | Cup Winners' Cup winners, Scottish champions |
| 5 | Ball-knowledge only | World Cup-winning managers, Asian Cup winners |

Each day has 7 prompts in **non-decreasing difficulty** (the build warns otherwise). A typical day is
`1, 2, 2, 3, 3, 4, 5`. Spread themes across the day: no more than about two World Cup prompts, one
squad prompt and one club-overlap prompt per day, and avoid putting a set next to its own
subset/superset (e.g. World Cup winners and World Cup top four) on the same day.

## Category types that work

A good category has a **closed, checkable list** with a **long tail**: a few answers everyone
knows, and a lot of correct answers hardly anyone thinks of. The tail is where the Top Bin and Ball
Knowledge points come from. Every prompt is our own wording, and each answer set is built from open
sources (Wikidata, Wikipedia). Don't copy questions or answer boards from TV quiz shows, websites or
apps.

| Type | Examples in the bank | Why it works / watch out for |
|---|---|---|
| **Winners of a competition** | European Cup, FA Cup, League Cup, Copa del Rey, DFB-Pokal, Ligue 1, Libertadores | The tail is old or defunct clubs (Old Carthusians, Sète, First Vienna). Phrase it "up to and including <last edition>". |
| **Losers / "never won"** | European Cup final losers who never won it | A twist on a familiar list. Players have to subtract the winners, so the obvious answers become wrong. |
| **Award winners** | Ballon d'Or, Golden Boy, PL Player of the Season, Golden Glove, Golden Ball, women's player awards | Recent winners are easy and early winners are hard. Check the latest ceremony. Say whether shared awards count. |
| **Squads** | Argentina 2022, England 1966, Brazil 2002, England Women Euro 2022, Spain Women 2023 | A fixed list of 22–26 names, with stars plus backup goalkeepers. Take it from the official squad list, not the matchday XI. |
| **Current membership** | 2026/27 Bundesliga / Serie A / Primeira Liga, 2026 MLS, 2026/27 Champions League league phase, 2026 World Cup teams | Topical and easy to verify, with a natural tail of small or promoted clubs. Always put the season in the text. Use a separate entity id when two clubs share a short name (`club:cd-nacional` and `club:nacional`). |
| **Ever took part** | Played at a World Cup / Women's World Cup / Euros, PL clubs, Euro hosts | Huge sets make a good difficulty 1–2 opener. Decide how defunct teams and renamed countries are handled. |
| **Geographic subsets** | African or CONCACAF World Cup nations | A familiar list cut down by region. It's harder than it sounds. |
| **Wordplay** | PL clubs with "City" in the name, single-word PL clubs, World Cup nations starting with "S" | Fun and quick to read. The rule has to be **mechanical** (spelling, not opinion). Name the language ("in English") and write the borderline cases (AFC Bournemouth) in `notes`. |
| **Records / thresholds** | 100+ England caps, 100+ PL goals, (joint) World Cup top scorers | Use a published list and give an as-of date, because thresholds get crossed mid-season. |
| **Connections** | Played for both Barcelona and Real Madrid / Arsenal and Tottenham / Liverpool and Everton / Man Utd and Man City / Man Utd and Real Madrid / Celtic and Rangers | Build these with `generate.py overlap` (category intersection + ETL stints, filtered on each player's infobox). **Senior first-team players only**: youth-only, reserve/B-team, wartime-guest and zero-appearance spells are excluded (the older bank files built with `tools/` did include them). If a pair can't be filtered reliably, skip it. |
| **People in a role** | England managers, Manchester United managers since 1945, World Cup-winning managers | Caretakers make up the tail. Say whether they count ("including caretakers"). |
| **Goalscorers in finals** | Scored in a World Cup final | Big historical tail. Penalty shoot-outs never count, and own goals don't count for the scorer's team. |
| **Women's football** | Women's World Cup nations / top scorers, Euro 2022 and 2023 World Cup squads, FIFA/Ballon d'Or women's award winners | Aim for at least one per day where possible. Popularity data for women's players is thinner, so check the tiers. |

Categories to avoid:
- Anything that needs an opinion ("greatest", "iconic", "known for").
- Sets with fewer than about 10 answers.
- Sets that change during the scheduled week without a cut-off date.
- Stadiums, cities or other entity kinds we don't model (`lib/types.ts` has player, club, country,
  competition and manager).
- Anything copied from an existing quiz.

### Calibrating priorWeight

Run `python3 data/prompts/build.py --tiers` and aim for this spread of starting tiers in each prompt:

- 1–2 answers start as **Tap-in** (more than 20% share): the answer everyone gives first.
- A handful start as **Header** or **Screamer**: well-known, but not the first thing people think of.
- Most start as **Top Bin** (1–5%).
- The genuinely obscure answers start as **Ball Knowledge** (under 1%).

Because mass is popularity *squared*, a priorWeight of 2 gives an answer 4× the mass. Raise the
weight for answers that are prompt-famous but not globally famous (Geoff Hurst in the 1966 squad,
Sevilla in the Europa League). Lower it for global stars who are only incidentally in the set
(Messi in "Golden Boy winners").

## Entities

- Ids follow `docs/DATA_FORMAT.md`: `<kind>:<slug>`, where the slug comes from the common English name
  (lowercase ASCII, hyphens), e.g. `club:paris-saint-germain`, `player:son-heung-min`. Add a
  disambiguator only on a clash (`player:luis-suarez` for the Uruguayan,
  `player:luis-suarez-miramontes` for the 1960 Ballon d'Or winner).
- **One entity per person.** `kind` is the role the person is best known for today. Guardiola,
  Ancelotti and Zagallo are `manager:`. Cruyff, Zidane, Beckenbauer and Dalglish are `player:`.
  A manager prompt can still list a `player:` entity as an answer.
- Countries use the country's Wikidata item (not the national team's). Defunct teams are separate
  entities (`country:soviet-union`, `country:yugoslavia`, `country:czechoslovakia`,
  `country:east-germany`, `country:serbia-and-montenegro`, `country:cis`). Renamed teams are
  **aliases** (`West Germany → germany`, `Zaire → dr-congo`, `Dutch East Indies → indonesia`).
  Great Britain (Olympics) is `country:great-britain` (Wikidata: United Kingdom).
- `popularity` in `entities_extra.json` is a rough fame estimate on the **same scale as the
  existing seed** (0–10,000, i.e. a 0–100 estimate × 100). The Data Engineer's page-view ETL can
  replace it later. `priorWeight` is relative, so rescaling doesn't break it.
- `entities_extra.json` also carries `enwiki` (English Wikipedia title), which
  `tools/resolve_qids.py` uses to fill and verify `wikidataId`. `build.py` drops it from the seed.
- Aliases: add surnames, nicknames, native spellings, short forms ("Barca", "Man Utd", "Spurs",
  "PSG", "Gladbach") and former names. Ambiguous aliases are fine ("Ronaldo", "Müller"). The matcher
  resolves them within the prompt's answer set. Run `build.py --verbose` to list them.

## How to add a prompt

1. Pick a **closed, verifiable** set: a competition's winners, an award, a fixed squad, or a
   Wikidata club overlap. Avoid sets you can't enumerate with confidence.
2. Build the list from at least one authoritative source (Wikipedia list page or Wikidata). For club
   overlaps, run `python3 data/prompts/tools/wd_club_overlap.py <QID_A> <QID_B>` or
   `python3 data/prompts/tools/petscan_overlap.py "<Club A> players" "<Club B> players"`. WDQS is
   rate-limited, so leave about a minute between queries.
3. Cross-check against a second source, and check the **latest edition** with a web search (the
   most recent season, tournament or award is where lists go stale).
4. Write `bank/<id>.json`. Add any missing entities and aliases to `entities_extra.json` /
   `aliases_extra.json`, then run `python3 data/prompts/tools/resolve_qids.py --write` and review
   every row it flags (`MISSING`, `DISAMBIG`, `CHECK`, `MISMATCH`).
5. Add the prompt to `schedule.json`, run `python3 data/prompts/build.py`, then run
   `npm run lint && npm run typecheck && npm test && npm run build`.

## Verification checklist (per prompt)

- [ ] The answer count matches the source's own total (e.g. "45 different clubs have won the FA Cup").
- [ ] The most recent edition is included (checked with a web search, not from memory).
- [ ] Shared/joint, defunct, renamed and successor cases are handled and written in `notes`.
- [ ] Every answer has the obvious aliases (surname, nickname, short name, native spelling).
- [ ] When in doubt, **include** a borderline answer. Rejecting a correct answer is the worst
      outcome for a player, and accepting an arguable one costs little.
- [ ] The prompt's time bound covers every date it is scheduled on.
- [ ] `priorWeight` is set for the answers whose prompt-specific salience differs a lot from their
      general fame.

## Current bank

Prompts-3 (Jan 2027) added a draft generator (`generate.py`, documented in `docs/QUESTIONS.md`) and 210
new prompts scheduled 2027-01-11 → 2027-02-09 (30 days × 7), plus 7 reviewed spares in `bank/` that are
not scheduled yet (allardyce-teams, germany-euro-96-squad, netherlands-euro-1988-squad,
netherlands-women-euro-2017-squad, south-korea-2002-squad, spain-2026-squad, uruguay-2010-squad). See the
"Prompts-3" sections of VERIFICATION.md for every 2025/26- and 2026-dependent fact.

The original 70 prompts are scheduled 2027-01-01 → 2027-01-10 (7 per day). Batch 1 (M2) covers 01-01 to 01-05, and
batch 2 covers 01-06 to 01-10 (see VERIFICATION.md for the facts checked for batch 2). Batch 1 sets were verified on 2026-12-30
against Wikipedia list pages and news reports for 2025/26 and the 2026 World Cup: Spain won the
2026 World Cup under Luis de la Fuente, Mbappé won the Golden Boot, PSG won the Champions League,
Aston Villa the Europa League, Arsenal the Premier League, Manchester City the FA Cup, Harry Kane the
2026 Ballon d'Or, and Morocco were awarded AFCON 2025.
