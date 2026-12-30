"""Popularity score on the seed's 0..10,000 scale (pure functions; see README "Popularity").

    x_pv = clamp01((log10(views + 1) - PV_LOG_MIN) / (PV_LOG_MAX - PV_LOG_MIN))
    x_sl = clamp01(ln(max(sitelinks, 1)) / ln(SL_CAP))
    x    = W_PV * x_pv + (1 - W_PV) * x_sl
    popularity = round(10000 * x ** EXPONENT)

Entities without pageviews (no enwiki article, or outside the fetched top N) use an estimate
of x_pv from a least-squares fit x_pv ~ a + b * x_sl over the entities that have both.
"""
from __future__ import annotations

import math
from typing import Iterable, Optional, Tuple

PV_LOG_MIN = 2.0  # 100 views/year (or fewer) -> 0
PV_LOG_MAX = 7.3  # ~20M views/year (Messi / Ronaldo territory) -> 1
SL_CAP = 250  # sitelinks at which x_sl saturates
W_PV = 0.75  # weight of pageviews vs sitelinks
EXPONENT = 3.0  # convexity: keeps household names well clear of cult answers

Fit = Tuple[float, float]


def _clamp01(x: float) -> float:
    return 0.0 if x < 0 else 1.0 if x > 1 else x


def x_pageviews(views: float) -> float:
    return _clamp01((math.log10(max(views, 0) + 1) - PV_LOG_MIN) / (PV_LOG_MAX - PV_LOG_MIN))


def x_sitelinks(sitelinks: float) -> float:
    return _clamp01(math.log(max(sitelinks, 1)) / math.log(SL_CAP))


def fit_pv_from_sitelinks(pairs: Iterable[Tuple[float, float]]) -> Fit:
    """Least squares x_pv ~ a + b * x_sl over (views, sitelinks) pairs. Falls back to identity."""
    xs, ys = [], []
    for views, sl in pairs:
        xs.append(x_sitelinks(sl))
        ys.append(x_pageviews(views))
    n = len(xs)
    if n < 10:
        return (0.0, 1.0)
    mx, my = sum(xs) / n, sum(ys) / n
    var = sum((x - mx) ** 2 for x in xs)
    if var == 0:
        return (my, 0.0)
    b = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / var
    return (my - b * mx, b)


def popularity(sitelinks: float, views: Optional[float], fit: Fit = (0.0, 1.0)) -> int:
    xs = x_sitelinks(sitelinks)
    xp = x_pageviews(views) if views is not None else _clamp01(fit[0] + fit[1] * xs)
    x = W_PV * xp + (1 - W_PV) * xs
    return int(round(10000 * x ** EXPONENT))
