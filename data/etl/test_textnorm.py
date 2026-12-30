import pytest

from textnorm import is_latin_text, normalize, slugify, umlaut_variant


@pytest.mark.parametrize(
    "raw, expected",
    [
        # examples from docs/DATA_FORMAT.md
        ("Mbappé", "mbappe"),
        ("Eto'o", "eto o"),
        ("Ødegaard", "odegaard"),
        ("Real Madrid C.F.", "real madrid c f"),
        # folds NFKD leaves intact
        ("Weißenberger", "weissenberger"),
        ("Łukasz Piszczek", "lukasz piszczek"),
        ("Šuker", "suker"),
        ("Đorđević", "dordevic"),
        ("Dæhli", "daehli"),
        ("Hjörtur", "hjortur"),
        ("Þórður", "thor ur"),  # ð is NOT folded by the TS contract (yet)
        ("Hakan Şükür", "hakan sukur"),
        ("Gündoğan", "gundogan"),
        ("  Kaká!! ", "kaka"),
        ("Ronaldo Luís Nazário de Lima", "ronaldo luis nazario de lima"),
        ("1. FC Köln", "1 fc koln"),
        ("Ｆｕｌｌｗｉｄｔｈ", "fullwidth"),  # NFKD compatibility fold
        ("", ""),
    ],
)
def test_normalize_matches_ts_contract(raw, expected):
    assert normalize(raw) == expected


def test_normalize_idempotent():
    for s in ["Mbappé", "Eto'o", "São Paulo FC", "Atlético de Madrid"]:
        assert normalize(normalize(s)) == normalize(s)


def test_slugify():
    assert slugify("Luís Figo") == "luis-figo"
    assert slugify("Arsenal F.C.") == "arsenal-fc"
    assert slugify("FC Barcelona") == "fc-barcelona"
    assert slugify("Samuel Eto'o") == "samuel-etoo"
    assert slugify("N'Golo Kanté") == "ngolo-kante"
    assert slugify("Paris Saint-Germain F.C.") == "paris-saint-germain-fc"


def test_is_latin_text():
    assert is_latin_text("Mbappé")
    assert is_latin_text("1. FC Köln")
    assert not is_latin_text("Месси")
    assert not is_latin_text("メッシ")


def test_umlaut_variant():
    assert umlaut_variant("Mesut Özil") == "Mesut Oezil"
    assert umlaut_variant("Bayern München") == "Bayern Muenchen"
    assert umlaut_variant("Messi") is None
