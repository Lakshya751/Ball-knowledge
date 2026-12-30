from build_seed import covered_years, decide_kind
from fetch import Stint
from merge import Candidate, assign_ids, merge_aliases, merge_entities


def C(qid, kind, name, pop, birth=None, names=()):
    return Candidate(qid=qid, kind=kind, name=name, popularity=pop, birth_year=birth, names=set(names))


def test_assign_ids_reuses_existing_wikidata_and_pins():
    existing = [
        {"id": "country:england", "kind": "country", "canonicalName": "England", "wikidataId": "Q21"},
        {"id": "player:ronaldo-nazario", "kind": "player", "canonicalName": "Ronaldo Nazário", "wikidataId": None},
    ]
    cands = [C("Q21", "country", "England", 109), C("Q529207", "player", "Ronaldo", 150),
             C("Q615", "player", "Lionel Messi", 250)]
    assign_ids(cands, existing, pinned={"Q529207": "player:ronaldo-nazario"})
    assert [c.id for c in cands] == ["country:england", "player:ronaldo-nazario", "player:lionel-messi"]


def test_assign_ids_matches_unpinned_existing_by_name_and_keeps_kind_from_id():
    existing = [{"id": "player:luis-enrique", "kind": "player", "canonicalName": "Luis Enrique", "wikidataId": None}]
    cands = [C("Q222789", "manager", "Luis Enrique", 120), C("Q999", "player", "Luis Enrique", 5)]
    assign_ids(cands, existing, pinned={})
    assert cands[0].id == "player:luis-enrique"
    assert cands[0].kind == "player"
    assert cands[1].id == "player:luis-enrique-q999"


def test_assign_ids_matches_by_alias_when_dominant():
    existing = [{"id": "player:ronaldo-nazario", "kind": "player", "canonicalName": "Ronaldo Nazário"}]
    cands = [C("Q529207", "player", "Ronaldo", 150, names={"ronaldo nazario", "r9"})]
    assign_ids(cands, existing, pinned={})
    assert cands[0].id == "player:ronaldo-nazario"


def test_assign_ids_collisions_are_deterministic():
    cands = [C("Q2", "player", "David Silva", 30, 1986), C("Q1", "player", "David Silva", 80, 1986),
             C("Q3", "player", "David Silva", 10, 1990)]
    assign_ids(cands, [], pinned={})
    ids = {c.qid: c.id for c in cands}
    assert ids == {"Q1": "player:david-silva", "Q2": "player:david-silva-1986",
                   "Q3": "player:david-silva-1990"}
    # same result regardless of input order
    again = [C("Q3", "player", "David Silva", 10, 1990), C("Q2", "player", "David Silva", 30, 1986),
             C("Q1", "player", "David Silva", 80, 1986)]
    assign_ids(again, [], pinned={})
    assert {c.qid: c.id for c in again} == ids


def test_assign_ids_never_steals_existing_ids():
    existing = [{"id": "player:bojan", "kind": "player", "canonicalName": "Bojan Krkić", "wikidataId": "Q5"}]
    cands = [C("Q6", "player", "Bojan", 50)]
    assign_ids(cands, existing, pinned={})
    assert cands[0].id == "player:bojan-q6"


def test_merge_entities_union_etl_wins():
    existing = [
        {"id": "player:luis-figo", "kind": "player", "canonicalName": "Luis Figo", "wikidataId": None, "popularity": 3200},
        {"id": "player:curated", "kind": "player", "canonicalName": "Hand Added", "popularity": 1},
    ]
    etl = [{"id": "player:luis-figo", "kind": "player", "canonicalName": "Luís Figo", "wikidataId": "Q483145", "popularity": 130}]
    out = merge_entities(etl, existing)
    assert out == [
        {"id": "player:curated", "kind": "player", "canonicalName": "Hand Added", "wikidataId": None, "popularity": 1},
        {"id": "player:luis-figo", "kind": "player", "canonicalName": "Luís Figo", "wikidataId": "Q483145", "popularity": 130},
    ]


def test_merge_entities_drops_duplicate_wikidata_id_on_kept_rows():
    existing = [{"id": "player:old", "kind": "player", "canonicalName": "Old", "wikidataId": "Q1"}]
    etl = [{"id": "player:new", "kind": "player", "canonicalName": "New", "wikidataId": "Q1", "popularity": 1}]
    out = {e["id"]: e for e in merge_entities(etl, existing)}
    assert out["player:new"]["wikidataId"] == "Q1"
    assert out["player:old"]["wikidataId"] is None


def test_merge_aliases_union_dedup_and_blocklist():
    entities = [{"id": "player:a", "canonicalName": "Alpha Beta"}, {"id": "player:b", "canonicalName": "Gamma"}]
    etl = [("player:a", "Beta"), ("player:a", "Alpha Beta"), ("player:b", "Ronaldinho")]
    existing = [("player:a", "béta"), ("player:a", "Hand Nick"), ("player:zzz", "orphan")]
    out = merge_aliases(etl, existing, entities, blocked={("player:b", "ronaldinho")})
    assert out == [
        {"entityId": "player:a", "alias": "Beta"},
        {"entityId": "player:a", "alias": "Hand Nick"},
    ]


def test_decide_kind():
    p = [Stint("Q", "club", 1990, 2006)]
    m_short = [Stint("Q", "club", 2016, 2018)]
    m_long = [Stint("Q", "club", 1986, 2013)]
    assert decide_kind(p, []) == "player"
    assert decide_kind([], m_short) == "manager"
    assert decide_kind(p, m_short) == "player"
    assert decide_kind([Stint("Q", "club", 1964, 1974)], m_long) == "manager"


def test_covered_years_counts_overlaps_once():
    s = [Stint("Q", "a", 2000, 2004), Stint("Q", "nt", 2002, 2006), Stint("Q", "b", None, None)]
    assert covered_years(s) == 7 + 2


def test_popularity_score_scale():
    from build_seed import popularity_score
    assert popularity_score(0) == 0
    assert popularity_score(250) == 10000
    assert popularity_score(400) == 10000  # capped
    assert popularity_score(112) == 2999
    assert popularity_score(9) < popularity_score(10) < popularity_score(50)
