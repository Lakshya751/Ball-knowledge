#!/usr/bin/env python3
"""Compile the prompt bank into the seed files.

Inputs (all in data/prompts/):
  bank/<prompt-id>.json   one prompt definition + frozen answer set (see README.md)
  schedule.json           [{"date": "YYYY-MM-DD", "prompts": [id1, ..., id7]}]  (order = position)
  entities_extra.json     entities the bank needs that the ETL may not provide yet
  aliases_extra.json      aliases for those (and other) entities

Outputs (data/seed/):
  prompts.json, prompt_answers.json, schedule.json   (owned by the Question Designer; fully rewritten)
  entities.json, aliases.json                         (owned by the Data Engineer; ADDITIVE ONLY:
                                                        missing ids / aliases are appended, existing
                                                        entries are never modified or removed)

Usage:
  python3 data/prompts/build.py           # validate + write
  python3 data/prompts/build.py --check   # validate only; exit 1 if seed files are out of date
"""
import glob
import json
import os
import re
import sys
import unicodedata

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
SEED = os.path.join(ROOT, "data", "seed")

KINDS = {"player", "club", "country", "competition", "manager"}
ID_RE = re.compile(r"^(player|club|country|competition|manager):[a-z0-9]+(-[a-z0-9]+)*$")
PROMPT_ID_RE = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
PROMPTS_PER_DAY = 7
MIN_ANSWERS = 8

# Must match lib/normalize.ts (see docs/DATA_FORMAT.md).
FOLDS = str.maketrans({"ß": "ss", "ø": "o", "Ø": "o", "æ": "ae", "Æ": "ae", "œ": "oe", "Œ": "oe",
                       "ł": "l", "Ł": "l", "đ": "d", "Đ": "d", "ı": "i", "þ": "th", "Þ": "th"})


def normalize(s: str) -> str:
    s = "".join(c for c in unicodedata.normalize("NFKD", s) if not unicodedata.combining(c))
    s = s.translate(FOLDS).lower()
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def line(obj) -> str:
    """One-object-per-line style used by the seed files: { "a": 1, "b": 2 }"""
    return "{ " + json.dumps(obj, ensure_ascii=False)[1:-1] + " }"


def dump_lines(rows) -> str:
    return "[\n" + ",\n".join("  " + line(r) for r in rows) + "\n]\n"


def dump_compact(rows) -> str:
    """Compact one-object-per-line style used by the ETL for entities.json / aliases.json."""
    return "[\n" + ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in rows) + "\n]\n"


def dump_pretty(rows) -> str:
    return json.dumps(rows, ensure_ascii=False, indent=2) + "\n"


# Day-one tiers, mirroring lib/scoring.ts: mass = (popularity * priorWeight) ** PRIOR_SHARPNESS.
PRIOR_SHARPNESS = 1.5
TIER_NAMES = ["Tap-in", "Header", "Screamer", "Top Bin", "Ball Knowledge"]


# Rank bands, mirroring RANK_BANDS in lib/scoring.ts: answers sorted most common
# first; the midpoint of each answer's cumulative slice picks the tier.
RANK_BANDS = [0.5, 0.75, 0.88, 0.97]


def tier_of_rank(rank: float) -> int:
    for i, limit in enumerate(RANK_BANDS):
        if rank <= limit:
            return i
    return 4


def tier_report(p, entities, verbose=False) -> str:
    masses = [(eid, (entities[eid].get("popularity", 0) * w) ** PRIOR_SHARPNESS) for eid, w in p["answers"]]
    total = sum(m for _, m in masses) or 1
    rows = sorted(((m / total, eid) for eid, m in masses), key=lambda r: (-r[0], r[1]))
    ranked, cum = [], 0.0
    for share, eid in rows:
        ranked.append((share, eid, tier_of_rank(cum + share / 2)))
        cum += share
    counts = [0] * 5
    for _, _, t in ranked:
        counts[t] += 1
    head = f"{p['id']} (d{p['difficulty']}, {len(rows)}): " + " / ".join(
        f"{TIER_NAMES[i]} {c}" for i, c in enumerate(counts))
    if not verbose:
        top = ", ".join(f"{eid.split(':')[1]} {s:.0%}" for s, eid, _ in ranked[:3])
        return head + f"   [{top}]"
    return head + "\n" + "\n".join(f"    {s:6.2%}  {TIER_NAMES[t]:14} {eid}" for s, eid, t in ranked)


class Errors(list):
    def add(self, msg):
        self.append(msg)


def main() -> int:
    check_only = "--check" in sys.argv
    errors, warnings = Errors(), []

    # ---------------------------------------------------------------- entities
    seed_entities = load(os.path.join(SEED, "entities.json"))
    seed_aliases = load(os.path.join(SEED, "aliases.json"))
    extra_entities = load(os.path.join(HERE, "entities_extra.json"))
    extra_aliases = load(os.path.join(HERE, "aliases_extra.json"))

    entities = {e["id"]: e for e in seed_entities}
    new_entities = []
    for e in extra_entities:
        eid = e["id"]
        if not ID_RE.match(eid):
            errors.add(f"entity id not a valid slug: {eid}")
        if e["kind"] not in KINDS or eid.split(":")[0] != e["kind"]:
            errors.add(f"entity kind mismatch: {eid} / {e['kind']}")
        if not e.get("canonicalName", "").strip():
            errors.add(f"entity without canonicalName: {eid}")
        if (e.get("popularity") or 0) < 0:
            errors.add(f"negative popularity: {eid}")
        if eid in entities:
            continue  # already present (seed / ETL wins); additive only
        row = {"id": eid, "kind": e["kind"], "canonicalName": e["canonicalName"],
               "wikidataId": e.get("wikidataId"), "popularity": e.get("popularity", 0)}
        entities[eid] = row
        new_entities.append(row)

    qids = {}
    for e in entities.values():
        q = e.get("wikidataId")
        if q:
            if q in qids:
                errors.add(f"duplicate wikidataId {q}: {qids[q]} and {e['id']}")
            qids[q] = e["id"]

    seen_alias = {(a["entityId"], normalize(a["alias"])) for a in seed_aliases}
    new_aliases = []
    for a in extra_aliases:
        eid = a["entityId"]
        if eid not in entities:
            errors.add(f"alias for unknown entity: {eid} / {a['alias']}")
            continue
        n = normalize(a["alias"])
        if not n or n == normalize(entities[eid]["canonicalName"]):
            continue  # empty or same as canonical name: redundant
        if (eid, n) in seen_alias:
            continue
        seen_alias.add((eid, n))
        new_aliases.append({"entityId": eid, "alias": a["alias"]})

    # ---------------------------------------------------------------- prompts
    bank = []
    for path in sorted(glob.glob(os.path.join(HERE, "bank", "*.json"))):
        p = load(path)
        pid = p["id"]
        if os.path.basename(path) != pid + ".json":
            errors.add(f"{path}: file name must be <id>.json")
        if not PROMPT_ID_RE.match(pid):
            errors.add(f"bad prompt id {pid}")
        if p.get("difficulty") not in (1, 2, 3, 4, 5):
            errors.add(f"{pid}: difficulty must be 1..5")
        if not p.get("text", "").startswith("Name "):
            warnings.append(f"{pid}: text should start with 'Name '")
        for key in ("category", "createdAt", "asOf", "method", "sources"):
            if not p.get(key):
                errors.add(f"{pid}: missing {key}")
        answers = p.get("answers", [])
        if len(answers) < MIN_ANSWERS:
            warnings.append(f"{pid}: only {len(answers)} answers")
        seen = set()
        for eid, w in answers:
            if eid not in entities:
                errors.add(f"{pid}: unknown entity {eid}")
            if eid in seen:
                errors.add(f"{pid}: duplicate answer {eid}")
            seen.add(eid)
            if not isinstance(w, (int, float)) or w < 0:
                errors.add(f"{pid}: bad priorWeight for {eid}")
        bank.append(p)
    ids = [p["id"] for p in bank]
    if len(set(ids)) != len(ids):
        errors.add("duplicate prompt ids")
    by_id = {p["id"]: p for p in bank}

    # Alias ambiguity inside a prompt (informational: the matcher must disambiguate, e.g. "Ronaldo").
    alias_index = {}
    for e in entities.values():
        alias_index.setdefault(normalize(e["canonicalName"]), set()).add(e["id"])
    for a in seed_aliases + new_aliases:
        alias_index.setdefault(normalize(a["alias"]), set()).add(a["entityId"])
    ambiguous = []
    for p in bank:
        ans = {eid for eid, _ in p["answers"]}
        for n, owners in alias_index.items():
            hit = owners & ans
            if len(hit) > 1:
                ambiguous.append(f"{p['id']}: '{n}' -> {sorted(hit)}")

    # ---------------------------------------------------------------- schedule
    schedule_src = load(os.path.join(HERE, "schedule.json"))
    schedule = []
    used = {}
    for day in schedule_src:
        d = day["date"]
        if not DATE_RE.match(d):
            errors.add(f"bad date {d}")
        if len(day["prompts"]) != PROMPTS_PER_DAY:
            errors.add(f"{d}: needs {PROMPTS_PER_DAY} prompts, has {len(day['prompts'])}")
        if len(set(day["prompts"])) != len(day["prompts"]):
            errors.add(f"{d}: repeated prompt")
        prev = 0
        for pos, pid in enumerate(day["prompts"], start=1):
            if pid not in by_id:
                errors.add(f"{d}: unknown prompt {pid}")
                continue
            diff = by_id[pid]["difficulty"]
            if diff < prev:
                warnings.append(f"{d}: position {pos} ({pid}) is easier than the one before it")
            prev = diff
            if pid in used:
                warnings.append(f"{pid} scheduled twice ({used[pid]} and {d})")
            used[pid] = d
            schedule.append({"date": d, "position": pos, "promptId": pid})
    unscheduled = [pid for pid in ids if pid not in used]

    # ---------------------------------------------------------------- outputs
    prompts_out = [{"id": p["id"], "text": p["text"], "category": p["category"],
                    "difficulty": p["difficulty"], "createdAt": p["createdAt"]} for p in bank]
    answers_out = [{"promptId": p["id"], "entityId": eid, "priorWeight": w}
                   for p in bank for eid, w in p["answers"]]
    outputs = {
        "prompts.json": dump_pretty(prompts_out),
        "prompt_answers.json": dump_lines(answers_out),
        "schedule.json": dump_lines(schedule),
    }
    if new_entities:
        outputs["entities.json"] = dump_compact(seed_entities + new_entities)
    if new_aliases:
        outputs["aliases.json"] = dump_compact(seed_aliases + new_aliases)

    for w in warnings:
        print("warning:", w, file=sys.stderr)
    for e in errors:
        print("ERROR:", e, file=sys.stderr)
    if errors:
        return 1

    stale = []
    for name, text in outputs.items():
        path = os.path.join(SEED, name)
        with open(path, encoding="utf-8") as f:
            current = f.read()
        if current != text:
            stale.append(name)
            if not check_only:
                with open(path, "w", encoding="utf-8") as f:
                    f.write(text)

    print(f"{len(bank)} prompts, {len(answers_out)} answers, {len(schedule_src)} scheduled days, "
          f"{len(new_entities)} entities + {len(new_aliases)} aliases appended")
    if unscheduled:
        print("unscheduled:", ", ".join(unscheduled))
    if ambiguous and "--verbose" in sys.argv:
        print("ambiguous aliases within prompts:\n  " + "\n  ".join(ambiguous))
    if "--tiers" in sys.argv:
        only = [a for a in sys.argv[1:] if not a.startswith("--")]
        for p in bank:
            if only and p["id"] not in only:
                continue
            print(tier_report(p, entities, verbose=bool(only)))
    if check_only and stale:
        print("out of date:", ", ".join(stale), "-> run python3 data/prompts/build.py", file=sys.stderr)
        return 1
    if stale and not check_only:
        print("wrote:", ", ".join(stale))
    return 0


if __name__ == "__main__":
    sys.exit(main())
