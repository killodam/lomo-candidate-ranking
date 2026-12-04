"""Runs the Python ranking methods and writes runs/<name>.jsonl.

Usage:
    .venv/bin/python methods/run_methods.py [tfidf] [bm25] [e5]

Without arguments all three run. Timings and the e5 truncation counts go to
runs/methods_stats.json (summarized in docs/METHODS.md).

    tfidf  scikit-learn TfidfVectorizer, word tokens in lower case, cosine
    bm25   rank_bm25.BM25Okapi, same tokens plus Snowball stemming (ru, en)
    e5     intfloat/multilingual-e5-base (sentence-transformers, CPU),
           "query: " + vacancy, "passage: " + profile, cosine similarity
"""

import json
import platform
import re
import subprocess
import sys
import time

import numpy as np

from common import RUNS, load_data, profile_text, ranking, tokenize, vacancy_text, write_run

E5_MODEL = "intfloat/multilingual-e5-base"
# Model files are pinned to one Hugging Face commit, so a later update of the
# model on the hub does not change the results.
E5_REVISION = "d128750597153bb5987e10b1c3493a34e5a4502a"
CYRILLIC = re.compile(r"[а-яё]")
LATIN = re.compile(r"^[a-z]+$")


def timed(fn):
    start = time.perf_counter()
    result = fn()
    return result, time.perf_counter() - start


def run_tfidf(vacancies, profiles):
    from sklearn.feature_extraction.text import TfidfVectorizer
    from sklearn.metrics.pairwise import linear_kernel

    docs = [profile_text(p) for p in profiles]
    vectorizer = TfidfVectorizer(tokenizer=tokenize, lowercase=False, token_pattern=None)
    matrix, index_s = timed(lambda: vectorizer.fit_transform(docs))

    def rank(v):
        query = vectorizer.transform([vacancy_text(v)])
        return linear_kernel(query, matrix).ravel()  # rows are L2-normalized: cosine

    return rank, index_s, {}


def run_bm25(vacancies, profiles):
    import snowballstemmer
    from rank_bm25 import BM25Okapi

    ru = snowballstemmer.stemmer("russian")
    en = snowballstemmer.stemmer("english")

    def stem_tokens(text):
        out = []
        for t in tokenize(text):
            if CYRILLIC.search(t):
                out.append(ru.stemWord(t))
            elif LATIN.match(t):
                out.append(en.stemWord(t))
            else:
                out.append(t)
        return out

    def build():
        return BM25Okapi([stem_tokens(profile_text(p)) for p in profiles])

    bm25, index_s = timed(build)

    def rank(v):
        return bm25.get_scores(stem_tokens(vacancy_text(v)))

    return rank, index_s, {}


def run_e5(vacancies, profiles):
    import torch
    from sentence_transformers import SentenceTransformer

    model, load_s = timed(lambda: SentenceTransformer(E5_MODEL, device="cpu", revision=E5_REVISION))
    limit = model.max_seq_length
    tok = model.tokenizer

    def n_tokens(text):
        return len(tok(text, add_special_tokens=True)["input_ids"])

    passages = ["passage: " + profile_text(p) for p in profiles]
    queries = ["query: " + vacancy_text(v) for v in vacancies]
    truncated = {
        "max_seq_length": limit,
        "vacancies_truncated": sum(n_tokens(q) > limit for q in queries),
        "profiles_truncated": sum(n_tokens(p) > limit for p in passages),
        "vacancy_tokens_max": max(n_tokens(q) for q in queries),
        "profile_tokens_max": max(n_tokens(p) for p in passages),
        "vacancies_truncated_ids": [v["id"] for v, q in zip(vacancies, queries) if n_tokens(q) > limit],
        "vacancies_truncated_tokens": {v["id"]: n_tokens(q) for v, q in zip(vacancies, queries) if n_tokens(q) > limit},
    }
    model.encode(["query: прогрев"], normalize_embeddings=True)  # warm-up, not timed
    matrix, index_s = timed(lambda: model.encode(passages, batch_size=16, normalize_embeddings=True, convert_to_numpy=True))

    def rank(v):
        q = model.encode(["query: " + vacancy_text(v)], normalize_embeddings=True, convert_to_numpy=True)
        return (matrix @ q[0]).ravel()

    extra = dict(truncated, model=E5_MODEL, model_revision=E5_REVISION, model_load_s=round(load_s, 2), torch_threads=torch.get_num_threads())
    return rank, index_s, extra


METHODS = {"tfidf": run_tfidf, "bm25": run_bm25, "e5": run_e5}


def main(names):
    vacancies, profiles = load_data()
    ids = [p["id"] for p in profiles]
    stats_path = RUNS / "methods_stats.json"
    stats = json.loads(stats_path.read_text(encoding="utf-8")) if stats_path.exists() else {}
    cpu = subprocess.run(["sysctl", "-n", "machdep.cpu.brand_string"], capture_output=True, text=True).stdout.strip() or platform.processor()
    stats["_machine"] = {"cpu": cpu, "python": platform.python_version(), "platform": platform.platform()}
    for name in names:
        rank, index_s, extra = METHODS[name](vacancies, profiles)
        records, times = [], []
        for v in vacancies:
            scores, s = timed(lambda: rank(v))
            # sorting into the harness record is part of ranking one vacancy
            rec, s_sort = timed(lambda: ranking(name, v["id"], ids, scores))
            records.append(rec)
            times.append(s + s_sort)
        path = write_run(name, records, ids)
        stats[name] = dict(extra,
                           profiles=len(profiles), vacancies=len(vacancies),
                           index_s=round(index_s, 4),
                           query_mean_ms=round(1000 * float(np.mean(times)), 2),
                           query_max_ms=round(1000 * float(np.max(times)), 2),
                           cold_mean_ms=round(1000 * (index_s + float(np.mean(times))), 1))
        print(f"{name}: {len(records)} vacancies x {len(ids)} profiles -> {path.relative_to(RUNS.parent)}; "
              f"index {index_s:.3f} s, per vacancy {stats[name]['query_mean_ms']} ms (with the index ready)")
        if name == "e5":
            print(f"e5: truncated to {extra['max_seq_length']} tokens: {extra['vacancies_truncated']} of {len(vacancies)} vacancies "
                  f"{extra['vacancies_truncated_ids']}, {extra['profiles_truncated']} of {len(profiles)} profiles")
    stats_path.write_text(json.dumps(stats, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    args = sys.argv[1:] or list(METHODS)
    unknown = [a for a in args if a not in METHODS]
    if unknown:
        sys.exit(f"unknown method(s): {' '.join(unknown)}; choose from {' '.join(METHODS)}")
    main(args)
