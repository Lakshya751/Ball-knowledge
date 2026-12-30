"""Scope and thresholds for the seed build. All QIDs were checked against Wikidata labels."""
from __future__ import annotations

# --------------------------------------------------------------------------------------
# Competitions emitted as kind "competition" (QID -> optional id slug override)
# --------------------------------------------------------------------------------------
COMPETITIONS = {
    # international (men's senior)
    "Q19317": None,  # FIFA World Cup
    "Q260858": None,  # UEFA European Championship
    "Q178750": None,  # Copa América
    "Q83145": None,  # Africa Cup of Nations
    "Q157894": None,  # AFC Asian Cup
    "Q189327": None,  # CONCACAF Gold Cup
    "Q171789": None,  # FIFA Confederations Cup
    "Q15980635": None,  # UEFA Nations League
    # continental / world club
    "Q18756": None,  # UEFA Champions League (incl. European Cup)
    "Q18760": None,  # UEFA Europa League (incl. UEFA Cup)
    "Q59365764": None,  # UEFA Conference League
    "Q40241": None,  # UEFA Cup Winners' Cup
    "Q484028": None,  # UEFA Super Cup
    "Q184795": None,  # Copa Libertadores
    "Q60585": None,  # Copa Sudamericana
    "Q223366": None,  # FIFA Club World Cup
    "Q182473": None,  # Intercontinental Cup
    "Q193041": None,  # AFC Champions League Elite
    "Q219261": None,  # CAF Champions League
    "Q83335": None,  # CONCACAF Champions Cup
    # leagues
    "Q9448": None,  # Premier League
    "Q754839": None,  # Football League First Division
    "Q19510": None,  # EFL Championship
    "Q324867": None,  # La Liga
    "Q15804": None,  # Serie A
    "Q82595": None,  # Bundesliga
    "Q13394": None,  # Ligue 1
    "Q167541": None,  # Eredivisie
    "Q182994": None,  # Primeira Liga
    "Q14377162": None,  # Scottish Premiership
    "Q187304": None,  # Scottish Premier League
    "Q485568": None,  # Süper Lig
    "Q18543": None,  # Major League Soccer
    "Q206813": None,  # Campeonato Brasileiro Série A
    "Q223170": None,  # Argentine Primera División
    "Q764690": None,  # Liga MX
    "Q255633": None,  # Saudi Pro League
    "Q216022": None,  # Belgian Pro League
    "Q182165": None,  # Russian Premier League
    "Q235114": None,  # Super League Greece
    # domestic cups / super cups
    "Q11151": None,  # FA Cup
    "Q11152": None,  # EFL Cup
    "Q189188": None,  # FA Community Shield
    "Q483794": None,  # Copa del Rey
    "Q485997": None,  # Supercopa de España
    "Q169918": None,  # Coppa Italia
    "Q19618": None,  # Supercoppa Italiana
    "Q150880": None,  # DFB-Pokal
    "Q212412": None,  # Coupe de France
    "Q653544": None,  # Trophée des Champions
    "Q216858": None,  # KNVB Cup
    "Q29224": None,  # Taça de Portugal
    "Q308822": None,  # Scottish Cup
}

# --------------------------------------------------------------------------------------
# Clubs: every team listed as a participant (P1923) of a season (P3450) of these
# competitions, for seasons starting in or after the given year (None = all seasons).
# --------------------------------------------------------------------------------------
CLUB_SEASON_SOURCES = {
    # top five leagues since ~1990 (First Division covers England before the PL)
    "Q9448": 1988, "Q754839": 1988, "Q324867": 1988, "Q15804": 1988, "Q82595": 1988, "Q13394": 1988,
    # other notable leagues
    "Q167541": 1995, "Q182994": 1995, "Q14377162": 1995, "Q187304": 1995, "Q485568": 1995,
    "Q18543": 1996, "Q206813": 1995, "Q223170": 1995, "Q216022": 2000, "Q182165": 2000,
    # continental club competitions
    "Q18756": None,  # every European Cup / Champions League participant
    "Q18760": 1990,
    "Q40241": 1980,
    "Q184795": 1990,
}

# Plus clubs that are simply notable: association football clubs with at least this many
# Wikipedia sitelinks anywhere in the world ...
CLUB_MIN_SITELINKS_WORLD = 35
# ... or in these countries (Portugal, Netherlands, Brazil, Argentina, Scotland, Turkey, USA,
# England, Spain, Italy, Germany, France) with at least CLUB_MIN_SITELINKS_COUNTRY sitelinks.
CLUB_COUNTRIES = ["Q45", "Q55", "Q155", "Q414", "Q22", "Q43", "Q30", "Q21", "Q29", "Q38", "Q183", "Q142"]
CLUB_MIN_SITELINKS_COUNTRY = 20
# Season participants / league members with fewer sitelinks than this are dropped (junk items).
CLUB_MIN_SITELINKS = 3

# National teams with fewer sitelinks are dropped (micro-nations, defunct regional sides).
COUNTRY_MIN_SITELINKS = 10

# --------------------------------------------------------------------------------------
# People
# --------------------------------------------------------------------------------------
# Players: anyone who was a member (P54) of an in-scope club or national team and has at
# least this many Wikipedia sitelinks.
PLAYER_MIN_SITELINKS = 15
# "Core" clubs (top-5 league participants since 1988 and every European Cup/UCL club):
# players of these clubs get a lower threshold so that cult/obscure answers exist.
PLAYER_MIN_SITELINKS_CORE = 9
CORE_SEASON_SOURCES = ["Q9448", "Q754839", "Q324867", "Q15804", "Q82595", "Q13394", "Q18756"]
# Floor used when downloading P54 memberships. The thresholds above are applied afterwards,
# so tuning them does not invalidate the download cache.
STINT_FETCH_MIN_SITELINKS = 7

# Managers: head coach (P286 / P6087) of an in-scope club or national team.
MANAGER_MIN_SITELINKS = 5

# --------------------------------------------------------------------------------------
# Aliases
# --------------------------------------------------------------------------------------
# Languages whose labels are considered for aliases (Latin script only is kept).
PERSON_LABEL_LANGS = ["en", "mul"]
TEAM_LABEL_LANGS = ["en", "mul", "es", "pt", "it", "de", "fr", "nl", "tr"]
ALT_LABEL_LANGS = ["en", "mul"]
MAX_ALIASES_PER_PERSON = 8
MAX_ALIASES_PER_TEAM = 14
MAX_ALIAS_LEN = 50
# Surname-only alias is added when the surname is unique among people in the dataset,
# or the most popular holder is at least this many times as popular as the runner-up.
SURNAME_DOMINANCE = 4.0
# Ambiguity report: only list aliases whose most popular target has at least this popularity.
AMBIGUITY_REPORT_MIN_POPULARITY = 0

# Popularity (formula in popularity.py and the README): enwiki pageviews over the last 12 months
# are fetched for the PAGEVIEWS_TOP_N entities with the most sitelinks, plus every entity used in
# a prompt answer set. The rest get a sitelinks-based estimate.
PAGEVIEWS_TOP_N = 2000
