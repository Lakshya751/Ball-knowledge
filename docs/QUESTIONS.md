# Writing a week of prompts

This is the repeatable weekly routine for the prompt bank (`data/prompts/`). The bank format, wording
rules and difficulty scale are in [`data/prompts/README.md`](../data/prompts/README.md); this page is
the workflow: **generate → review → fact-check → calibrate → schedule → check → commit**.

Budget about 7 new prompts per scheduled day. Never reuse a prompt that is already in
`schedule.json` (`build.py` warns when a prompt is scheduled twice).

## 0. Setup

```sh
git checkout -b feat/prompts-<n> main
# Optional, for club-overlap candidates from Wikidata stints (gitignored, ~13 MB):
python3 data/etl/build_seed.py --offline   # or copy data/etl/out/stints.json from a previous run
```

`generate.py` needs only the Python standard library and network access to en.wikipedia.org and
wikidata.org. Every response is cached in `data/raw/prompts-cache/` (gitignored), so re-running a
template is instant and doesn't hit the APIs again. The User-Agent is generic
(`BallKnowledgePrompts/0.1`). On HTTP 429 the script backs off (honouring `Retry-After`) and retries.
Don't run several generators in parallel.

## 1. Generate drafts

`python3 data/prompts/generate.py <template> --id <prompt-id> [options]` writes
`data/prompts/drafts/<id>.json` (gitignored). A draft has the bank format plus two review-only keys:
`_new_entities` (entities the set needs that the seed doesn't have, with a popularity estimate) and
`_review` (everything the generator was unsure about). **A draft is never a bank file.**

| Template | Use for | Example |
|---|---|---|
| `squad` | A nation's tournament squad, parsed from `{{nat fs g player}}` rows of a Wikipedia "… squads" page | `squad --page "2006 FIFA World Cup squads" --section Italy --id italy-2006-squad` |
| `overlap` | "Played for both X and Y" (senior first team only, see below) | `overlap --a "Chelsea F.C." --b "Arsenal F.C." --id arsenal-and-chelsea` |
| `managers` | People who managed a club (category "<Club> managers" + infobox check; caretakers flagged) | `managers --club "Tottenham Hotspur F.C." --id tottenham-managers` |
| `wc-scorers` | A nation's men's (or `--women`) World Cup goalscorers, from every tournament's goalscorer list | `wc-scorers --codes GER,FRG --id germany-world-cup-scorers` |
| `final-scorers` | Scorers in a list of finals (Football box `goals1/goals2`, replays included, own goals and shoot-outs excluded) | `final-scorers --pages-file finals.txt --id euro-final-scorers` |
| `career` | Clubs a player played for (senior `clubsN`) or teams a manager managed (`manager_clubsN`, national teams mapped to countries); youth/reserve/assistant spells skipped, loans and caretaker spells kept | `career --person "Claudio Ranieri" --role manager --id ranieri-teams` |
| `lineup` | Players who appeared for one side in a match: starting XI + substitutes with `{{subon}}`, from the line-up tables of a final's article | `lineup --page "2026 UEFA Champions League final" --team 2 --id arsenal-2026-final` |
| `links` | Any Wikipedia list page: all links in a section (or one table column) that look like the wanted kind | `links --page "FIFA Puskás Award" --section Winners --kind player --id puskas-award` |
| `winners` / `nations` | Competition winners / tournament participants straight from Wikidata (P1346 / P1923 on season items) | `winners --competition Q18756 --id coppa-italia-winners` |
| `titles` | A hand-made list of Wikipedia titles (awards, hosts, records you typed from a list page) | `titles --file list.txt --kind player --id …` |

Other commands:
- `generate.py check-aliases <id>` prints how each answer can be typed and which surnames/partials
  are shared inside the set.
- `generate.py promote <id>` copies a reviewed draft into `bank/` and appends the draft's
  `_new_entities` that the answers use to `entities_extra.json`.

Entity resolution: every Wikipedia title is resolved (redirects followed) to its Wikidata QID and
matched to `data/seed/entities.json` + `entities_extra.json` by `wikidataId`. Anything unmatched
becomes a proposed new entity: id = `<kind>:<slug of the title without "(…)">` (with
`-<birth year>` or `-<qid>` on a clash), popularity estimated from the Wikidata sitelink count with the
ETL's fallback fit, so it sits on the same 0–10,000 scale as the seed.

### Club overlaps: senior first team only

Wikipedia categories ("Arsenal F.C. players") and Wikidata P54 both include academy, reserve and
wartime-guest players. `overlap` therefore:
1. takes candidates from the category intersection **plus** ETL stints (so a player missing from one
   source still shows up);
2. parses each candidate's `{{Infobox football biography}}` and keeps them only if **both** clubs
   appear as senior spells: `clubsN` (loans count), not `youth_clubsN`, not a B/reserve team (those
   link to a different article), no "(guest)", and `capsN` > 0;
3. flags candidates without an infobox club list as `NO INFOBOX … CHECK BY HAND`.

Every `EXCLUDED` line in `_review` says why. Read them: a 0-appearance senior spell (Clive Allen at
Arsenal) is excluded on purpose, and the notes should say so. If a pair has many NO INFOBOX or
pre-war players you can't check, skip the pair.

## 2. Review

For every draft:
1. Open the source page next to the draft. The answer count should match the source's own total
   (squad size, number of winners, "N clubs have won…").
2. Remove links that aren't answers (the `links` template keeps anything that looks like the right
   kind, e.g. a runner-up or a club mentioned in a footnote).
3. Add answers the page mentions only in text (unlinked names, renamed/defunct clubs).
4. Decide the edge cases (shared awards, defunct clubs, replays, caretakers, renamed countries) and
   write them in `notes`.
5. Look at each `_new_entities` row: canonicalName (no "F.C.", with accents), kind, and that the
   QID is the person/club rather than a disambiguation page.

## 3. Fact-check

- Cross-check the set against a second source (the competition's official site, the club's list
  page, or the season article). Put every source you used in `sources`.
- **Anything that depends on 2025/26 or 2026 results** (latest winner, latest squad, current
  members, records with a cut-off) gets a row in `data/prompts/VERIFICATION.md`: the fact, the
  verified result, the prompts it affects and the source.
- Prefer closed sets. A set that can change during the 2026/27 season needs a cut-off in the text
  ("up to and including 2025/26") or must be a fixed membership ("in the 2026/27 Premier League").

## 4. Aliases

The matcher already accepts the canonical name, any alias, a space-less form ("vanpersie") and any
trailing part of a multi-word name ("Pirlo", "van Persie", "L Messi"). So surnames do **not** need
aliases. Add aliases to `aliases_extra.json` for:
- mononyms and nicknames (Bono → Yassine Bounou, Ronaldão),
- changed names (Lindsey Horan → Lindsey Heaps, Mallory Pugh → Mallory Swanson),
- club and country short forms (Spurs, Man Utd, Gladbach, USA, Holland),
- transliterations (Angelos/Aggelos Charisteas).

Then run `generate.py check-aliases <id>` and look at shared keys. Shared surnames inside a set
(the Neville brothers, three Carvalhos) are fine: the player is asked to be more specific. A *wrong*
shared key (an alias that points at the wrong person) must be fixed.

## 5. Calibrate priorWeight

```sh
python3 data/prompts/build.py --check --tiers <prompt-id>
```

The target spread (see README): 1–2 Tap-ins, a handful of Headers/Screamers, most answers Top Bin,
the genuinely obscure ones Ball Knowledge. Rules of thumb:
- Seed popularity is a blend of pageviews and sitelinks, and some older hand estimates are low
  (e.g. Materazzi 800). Think in terms of a **target fame on the 0–10,000 scale** (Messi ≈ 9,500, a
  star ≈ 4,000–6,000, a regular ≈ 2,000, a squad filler ≈ 800–1,200) and set
  `priorWeight = target / popularity`.
- Prompt-famous answers go up (the 2006 final scorers, Roger Milla in Cameroon 1990); global stars
  who are only incidentally in the set go down.
- A global superstar (Brazil, Messi, Real Madrid) must never start in Top Bin or Ball Knowledge.

## 6. Schedule

Add days to `data/prompts/schedule.json` (`{"date": …, "prompts": [7 ids]}`):
- difficulties in non-decreasing order, typically `1, 2, 2, 3, 3, 4, 5`;
- a mix each day: nations, clubs, players, managers; at most one squad and one club-overlap prompt a
  day and no more than two World Cup prompts;
- at least one non-Premier-League/non-European topic most days (Libertadores, AFCON, MLS, Asian Cup,
  Brasileirão…) and a women's football prompt at least twice a week;
- no near-duplicates in the same week (e.g. two squads of the same team, a set next to its own
  subset).

## 7. Check and commit

```sh
python3 data/prompts/build.py          # writes data/seed/*
python3 data/prompts/build.py --check  # must pass
npx vitest run && npx tsc --noEmit
```

Commit after every ~10 scheduled days so progress is saved. Update the "Current bank" section of
`data/prompts/README.md` and the verification table.

## Lessons from the first run (Jan 2027)

- Check every table-based set with the rendered table, not just the links: `links` drafts pick up runners-up,
  footnotes and navboxes. A quick way is to print the page's table rows as text and compare counts.
- Infobox `capsN` counts **league** games only. A 0 there can hide a cup or European appearance (Solanke for
  Chelsea, Beardsley for Man Utd): scan the `EXCLUDED … ZERO-CAPS` lines for famous names and add them by hand.
- Football boxes also list missed penalties (`{{penmiss}}`); `final-scorers` skips them, but read the review notes.
- Newer World Cup articles fill the goalscorer list from a data module; `wc-scorers` falls back to the rendered HTML.
- Two redirect titles can resolve to the same item; `map_titles` dedupes by QID, but check `-q…` suffixed ids.
- Seed labels can be vandalised on Wikidata (Djalma Santos was "Neymar Mbappé"). Skim canonical names of a set.
- Keep a supply of easy openers (difficulty 1–2): "clubs X played for", recent tournament participants,
  famous final line-ups and final scorers work well.
