from aliases import (
    ambiguity_report,
    choose_surname_aliases,
    club_short_names,
    country_from_team_label,
    dedup_aliases,
    expand_variants,
    is_good_alias,
    pick_aliases,
    surname_candidates,
)


def test_is_good_alias_filters():
    assert is_good_alias("CR7")
    assert is_good_alias("Mbappé")
    assert not is_good_alias("Messi, Lionel")  # catalogue inversion
    assert not is_good_alias("Месси")  # non-Latin script
    assert not is_good_alias("🇧🇷")  # normalizes to nothing
    assert not is_good_alias("X")  # too short
    assert not is_good_alias("1904")  # bare number
    assert not is_good_alias("a" * 80)


def test_club_short_names():
    assert club_short_names("Arsenal F.C.") == ["Arsenal"]
    assert club_short_names("AC Milan") == ["Milan"]
    assert club_short_names("Real Madrid CF") == ["Real Madrid"]
    assert club_short_names("1. FC Köln") == ["Köln"]
    assert club_short_names("Borussia Dortmund") == []
    # never reduce to a meaningless word
    assert club_short_names("Real Club") == []
    assert club_short_names("FC United") == []


def test_country_from_team_label():
    assert country_from_team_label("Brazil men's national football team") == "Brazil"
    assert country_from_team_label("Germany men's national association football team") == "Germany"
    assert country_from_team_label("East Germany national football team") == "East Germany"
    assert country_from_team_label("United States men's national soccer team") == "United States"


def test_surname_candidates():
    assert surname_candidates("Kylian Mbappé", ["Mbappé"]) == ["Mbappé"]
    assert surname_candidates("Virgil van Dijk", ["van Dijk"]) == ["van Dijk"]
    # family name not at the end of the display name -> none
    assert surname_candidates("Luis Enrique", ["Martínez"]) == []
    # mononyms get none
    assert surname_candidates("Ronaldinho", ["Assis Moreira"]) == []
    # display spelling preferred over the family-name label
    assert surname_candidates("Mesut Özil", ["Ozil"]) == ["Özil"]


def test_choose_surname_unique_and_dominant():
    holders = {
        "mbappe": [("player:kylian-mbappe", 150), ("player:ethan-mbappe", 20)],
        "silva": [("player:david-silva", 80), ("player:thiago-silva", 75), ("player:bernardo-silva", 60)],
        "messi": [("player:lionel-messi", 250)],
        "neville": [("player:gary-neville", 50), ("player:phil-neville", 40)],
        "chelsea": [("player:someone-chelsea", 9)],
    }
    other = {"chelsea": {"club:chelsea-fc"}, "messi": {"player:lionel-messi"}}
    got = choose_surname_aliases(holders, other, dominance=4.0)
    assert got == {"player:kylian-mbappe": "mbappe", "player:lionel-messi": "messi"}


def test_dedup_aliases_by_normalized_form_and_canonical():
    canon = {"player:kylian-mbappe": "kylian mbappe", "player:x": "x y"}
    rows = [
        ("player:kylian-mbappe", "Mbappé"),
        ("player:kylian-mbappe", "Mbappe"),  # same normalized form -> dropped
        ("player:kylian-mbappe", "Kylian Mbappe"),  # equals canonical -> dropped
        ("player:kylian-mbappe", " Donatello "),
        ("player:unknown", "Ghost"),  # unknown entity -> dropped
        ("player:x", "Mbappe"),  # same alias, other entity -> kept
    ]
    assert dedup_aliases(rows, canon) == [
        ("player:kylian-mbappe", "Mbappé"),
        ("player:kylian-mbappe", "Donatello"),
        ("player:x", "Mbappe"),
    ]


def test_expand_and_pick():
    assert expand_variants(["Özil"]) == ["Özil", "Oezil"]
    assert pick_aliases(["Mbappé", "Mbappe", "KM", "Donatello"], 2) == ["Mbappé", "KM"]


def test_ambiguity_report():
    ents = [
        {"id": "player:ronaldo-nazario", "canonicalName": "Ronaldo Nazário", "popularity": 150},
        {"id": "player:cristiano-ronaldo", "canonicalName": "Cristiano Ronaldo", "popularity": 200},
        {"id": "player:lionel-messi", "canonicalName": "Lionel Messi", "popularity": 250},
    ]
    aliases = [("player:ronaldo-nazario", "Ronaldo"), ("player:cristiano-ronaldo", "Ronaldo"),
               ("player:lionel-messi", "Messi")]
    rep = ambiguity_report(ents, aliases)
    assert len(rep) == 1
    assert rep[0]["alias"] == "ronaldo"
    assert [e["id"] for e in rep[0]["entities"]] == ["player:cristiano-ronaldo", "player:ronaldo-nazario"]
