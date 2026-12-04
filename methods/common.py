"""Shared parts of the Python ranking methods (docs/METHODS.md).

Profile text is built from the same fields the v1 engine reads
(docs/DATA_SCHEMA.md, section 4): title, skills, every job's role, company and
description, the first university and the summary. Output is written in the
harness format (docs/DATA_SCHEMA.md, section 5): every profile ranked for every
vacancy.
"""

import json
import re
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
RUNS = ROOT / "runs"

WORD_RE = re.compile(r"\w+")


def read_jsonl(path):
    with open(path, encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def load_data():
    vacancies = read_jsonl(DATA / "vacancies.jsonl")
    profiles = read_jsonl(DATA / "profiles.jsonl")
    return vacancies, profiles


def profile_text(p):
    """One text per profile from the fields v1 uses, one field per line."""
    parts = [p["title"], ", ".join(p["skills"])]
    for job in p["experience"]:
        parts += [job["role"], job["company"], job["description"]]
    if p["education"]:
        parts.append(p["education"][0]["university"])
    parts.append(p["summary"])
    return "\n".join(x for x in parts if x)


def vacancy_text(v):
    """v1 gets only the vacancy text too (harness/lib/lomo_row.js)."""
    return v["text"]


def tokenize(text):
    """Words (letters, digits, underscore) in lower case."""
    return WORD_RE.findall(text.lower())


def ranking(name, vacancy_id, profile_ids, scores):
    """Harness record: all profiles by score, ties kept in file order.

    score is the similarity scaled to 0..99 relative to the best profile of
    this vacancy, as the engines do (docs/DATA_SCHEMA.md, section 5).
    """
    scores = np.asarray(scores, dtype=float)
    order = np.argsort(-scores, kind="stable")
    best = scores[order[0]]
    scaled = np.clip(np.rint(99 * scores / best), 0, 99) if best > 0 else np.zeros_like(scores)
    ranked = [{"profile_id": profile_ids[i], "score": int(scaled[i]), "rank": r + 1} for r, i in enumerate(order)]
    return {"vacancy_id": vacancy_id, "engine": name, "engine_returned": len(ranked), "ranked": ranked}


def write_run(name, records, profile_ids):
    ids = set(profile_ids)
    for rec in records:
        got = [r["profile_id"] for r in rec["ranked"]]
        if len(got) != len(ids) or set(got) != ids:
            raise ValueError(f"{name}: {rec['vacancy_id']} does not rank every profile exactly once")
        if [r["rank"] for r in rec["ranked"]] != list(range(1, len(got) + 1)):
            raise ValueError(f"{name}: {rec['vacancy_id']} ranks are not 1..N")
    RUNS.mkdir(exist_ok=True)
    path = RUNS / f"{name}.jsonl"
    with open(path, "w", encoding="utf-8") as f:
        for rec in records:
            f.write(json.dumps(rec, ensure_ascii=False, separators=(",", ":")) + "\n")
    return path
