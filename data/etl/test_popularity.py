import datetime as dt

import popularity as pop
from build_seed import score_popularity
from merge import Candidate
from pageviews import last_12_months


def test_scale_bounds():
    assert pop.popularity(0, 0) == 0
    assert pop.popularity(1, None) == 0
    assert pop.popularity(10_000, 10**9) == 10000  # both signals saturate
    for sl in (1, 9, 50, 250, 400):
        for views in (None, 0, 500, 10**5, 10**8):
            assert 0 <= pop.popularity(sl, views) <= 10000


def test_monotonic_in_both_signals():
    assert pop.popularity(30, 1_000) < pop.popularity(30, 100_000) < pop.popularity(30, 5_000_000)
    assert pop.popularity(10, 100_000) < pop.popularity(100, 100_000)


def test_log_scaled_pageviews():
    # each 10x in views moves x_pv by the same step
    step = pop.x_pageviews(10_000) - pop.x_pageviews(1_000)
    assert abs((pop.x_pageviews(100_000) - pop.x_pageviews(10_000)) - step) < 1e-3
    assert pop.x_pageviews(50) == 0.0
    assert pop.x_pageviews(10**9) == 1.0


def test_household_names_separate_from_cult_answers():
    star = pop.popularity(250, 15_000_000)  # Messi-level
    cult = pop.popularity(15, 30_000)  # Bojan-level
    assert star >= 9000
    assert star / cult > 5


def test_fit_and_fallback():
    # synthetic data where views grow with sitelinks
    span = pop.PV_LOG_MAX - pop.PV_LOG_MIN
    pairs = [(10 ** (pop.PV_LOG_MIN + span * pop.x_sitelinks(sl)), sl) for sl in range(5, 250, 5)]
    a, b = pop.fit_pv_from_sitelinks(pairs)
    assert abs(a) < 1e-3 and abs(b - 1) < 1e-3
    assert pop.fit_pv_from_sitelinks([(100, 5)]) == (0.0, 1.0)  # too few samples -> identity
    # missing views use the fit
    assert pop.popularity(100, None, (0.0, 1.0)) == pop.popularity(100, 10 ** (pop.PV_LOG_MIN + span * pop.x_sitelinks(100)) - 1)


def test_score_popularity_uses_team_article_for_countries():
    cands = [Candidate("Q155", "country", "Brazil", 112), Candidate("Q615", "player", "Lionel Messi", 250),
             Candidate("Q1", "player", "Nobody", 9)]
    views = {"Q83459": 3_000_000, "Q615": 15_000_000}
    scores, _ = score_popularity(cands, {"Q155": "Q83459"}, views)
    assert scores["Q155"] == pop.popularity(112, 3_000_000)
    assert scores["Q615"] == pop.popularity(250, 15_000_000)
    assert 0 <= scores["Q1"] < scores["Q155"]


def test_last_12_months():
    assert last_12_months(dt.date(2026, 12, 30)) == ("2025120100", "2026113000")
    assert last_12_months(dt.date(2027, 1, 5)) == ("2026010100", "2026123100")
    assert last_12_months(dt.date(2026, 3, 1)) == ("2025030100", "2026022800")
