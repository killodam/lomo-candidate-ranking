"""First comparison of the ranking methods on the LLM relevance labels.

Usage:
    .venv/bin/python analysis/evaluate.py

Inputs: annotation/llm_labels.csv (llm_score 0-3), annotation/pool.csv (which
vacancy and profile a pair is), runs/<method>.jsonl, data/vacancies.jsonl,
data/profiles.jsonl; data/profiles_meta.jsonl only for choosing and describing
the defence example. Outputs: results/metrics.csv, results/metrics.md,
results/examples.md. Every number in these files comes from this script.

Conventions (written into results/metrics.md as well):
- a profile without a label is not relevant (grade 0);
- nDCG@k: gain 2^grade - 1, discount log2(rank + 1); the ideal ranking is
  built from all labels of the vacancy;
- Recall@5, MAP, MRR: relevant = grade 2 or 3; AP over the full ranking (every
  method ranks all profiles), divided by the number of relevant profiles;
- paired bootstrap over vacancies for the difference to v1: N_BOOT resamples
  of the 30 vacancies with replacement, percentile 95% interval.

The data (vacancy and profile texts, LLM rationales) are in Russian and are
quoted as they are. Russian tokens and skill names in results/examples.md get
an English gloss from analysis/gloss_en.py.

analysis/human_check.py imports load(), compute_metrics() and bootstrap() from
here, so both reports use the same metrics and the same bootstrap draws.
"""

import csv
import json
import re
import subprocess
from collections import defaultdict
from pathlib import Path

import numpy as np

from gloss_en import GLOSS

SEED = 20261204
N_BOOT = 10_000
RELEVANT = 2
KS = (5, 10)

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "results"
METHODS = [  # short name used in the report, file in runs/
    ("v1", "backend_deterministic_v1"),
    ("tfidf", "tfidf"),
    ("bm25", "bm25"),
    ("e5", "e5"),
]
NAMES = [m for m, _ in METHODS]
BASELINE = "v1"
POOL_METHODS = ("v1", "bm25", "e5")
E5_MODEL = "intfloat/multilingual-e5-base"  # same model and revision as methods/run_methods.py
E5_REVISION = "d128750597153bb5987e10b1c3493a34e5a4502a"
METRICS = ["nDCG@5", "nDCG@10", "Recall@5", "MAP", "MRR"]
TYPE_EN = {"strong": "strong", "near": "near", "adjacent": "adjacent", "paraphrase": "paraphrase",
           "lexical_trap": "lexical trap", "background": "background"}
CYRILLIC = re.compile(r"[А-Яа-яЁё]")


# ---------------------------------------------------------------- data

def en_list(items):
    """'a', 'a and b', 'a, b and c'."""
    items = list(items)
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " and " + items[-1]


def read_jsonl(path):
    with open(path, encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def read_csv(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def load():
    """LLM labels as grade[vacancy][profile], plus rationales, pool texts and every method's ranking."""
    pool = {r["pair_id"]: r for r in read_csv(ROOT / "annotation/pool.csv")}
    labels = read_csv(ROOT / "annotation/llm_labels.csv")
    if {r["pair_id"] for r in labels} != set(pool):
        raise SystemExit("llm_labels.csv does not cover exactly the pairs of pool.csv")
    grade, why, readable = defaultdict(dict), defaultdict(dict), defaultdict(dict)
    for r in labels:
        p = pool[r["pair_id"]]
        v, pid = p["vacancy_id"], p["profile_id"]
        grade[v][pid] = int(r["llm_score"])
        why[v][pid] = r["rationale"]
        readable[v][pid] = p["profile_text"]
    vacancies = read_jsonl(ROOT / "data/vacancies.jsonl")
    runs = {}
    for short, name in METHODS:
        recs = {r["vacancy_id"]: [x["profile_id"] for x in sorted(r["ranked"], key=lambda x: x["rank"])]
                for r in read_jsonl(ROOT / "runs" / f"{name}.jsonl")}
        if set(recs) != {v["id"] for v in vacancies}:
            raise SystemExit(f"runs/{name}.jsonl does not cover all vacancies")
        runs[short] = recs
    return vacancies, grade, why, readable, runs


# ---------------------------------------------------------------- metrics

def dcg(grades):
    return sum((2 ** g - 1) / np.log2(i + 2) for i, g in enumerate(grades))


def metrics_for(ranking, labels):
    g = [labels.get(pid, 0) for pid in ranking]
    ideal = sorted(labels.values(), reverse=True)
    rel = [x >= RELEVANT for x in g]
    n_rel = sum(x >= RELEVANT for x in labels.values())
    out = {}
    for k in KS:
        idcg = dcg(ideal[:k])
        out[f"nDCG@{k}"] = dcg(g[:k]) / idcg if idcg > 0 else 0.0
    out["Recall@5"] = sum(rel[:5]) / n_rel
    hits, ap, first = 0, 0.0, None
    for i, r in enumerate(rel):
        if r:
            hits += 1
            ap += hits / (i + 1)
            if first is None:
                first = i + 1
    out["MAP"] = ap / n_rel
    out["MRR"] = 1 / first
    for k in KS:
        out[f"judged@{k}"] = sum(pid in labels for pid in ranking[:k]) / k
    out["relevant"] = n_rel
    return out


def compute_metrics(grade, runs, vids):
    """per[method][vacancy][metric] for one set of labels."""
    return {m: {v: metrics_for(runs[m][v], grade[v]) for v in vids} for m in NAMES}


def bootstrap(per, vids, metrics=METRICS):
    """Paired bootstrap of (method - v1) over vacancies.

    The resample indices depend only on SEED, N_BOOT and the number of
    vacancies, so every call (and every set of labels) uses the same draws.
    Returns {(method, metric): (mean difference, 2.5%, 97.5%, vacancies better, vacancies worse)}.
    """
    rng = np.random.default_rng(SEED)
    idx = rng.integers(0, len(vids), size=(N_BOOT, len(vids)))
    boot = {}
    for m in NAMES:
        if m == BASELINE:
            continue
        for k in metrics:
            d = np.array([per[m][v][k] - per[BASELINE][v][k] for v in vids])
            means = d[idx].mean(axis=1)
            lo, hi = np.percentile(means, [2.5, 97.5])
            boot[(m, k)] = (float(d.mean()), float(lo), float(hi), int(np.sum(d > 0)), int(np.sum(d < 0)))
    return boot


def quadratic_kappa(a, b, k=4):
    """Cohen's kappa with quadratic weights for grades 0..k-1."""
    o = np.zeros((k, k))
    for x, y in zip(a, b):
        o[x, y] += 1
    return kappa_from_matrix(o, quadratic=True)


def kappa_from_matrix(o, quadratic=True):
    """Cohen's kappa from a (possibly weighted) confusion matrix; NaN when undefined."""
    k = o.shape[0]
    if quadratic:
        w = np.array([[(i - j) ** 2 / (k - 1) ** 2 for j in range(k)] for i in range(k)])
    else:
        w = 1 - np.eye(k)
    e = np.outer(o.sum(1), o.sum(0)) / o.sum()
    denom = (w * e).sum()
    return float(1 - (w * o).sum() / denom) if denom > 0 else float("nan")


def mean(values):
    return float(np.mean(values)) if len(values) else float("nan")


# ---------------------------------------------------------------- explanations

def v1_explanations(pairs):
    """Token shares of the v1 cosine, from the engine itself (analysis/v1_explain.js)."""
    payload = json.dumps([{"vacancy_id": v, "profile_id": p} for v, p in pairs])
    done = subprocess.run(["node", str(ROOT / "analysis/v1_explain.js")], input=payload, capture_output=True,
                          text=True, check=True, cwd=ROOT)
    return {(r["vacancy_id"], r["profile_id"]): r for r in json.loads(done.stdout)}


def profile_segments(p):
    # The segments are profile quotes and the e5 input. "Навыки: " ("Skills: ")
    # stays in Russian like the rest of the profile text.
    segs = [p["title"]]
    if p["skills"]:
        segs.append("Навыки: " + ", ".join(p["skills"]))
    for job in p["experience"]:
        for sentence in re.split(r"(?<=[.!?])\s+", job["description"]):
            if sentence.strip():
                segs.append(f"{job['role']}: {sentence.strip()}")
    for sentence in re.split(r"(?<=[.!?])\s+", p["summary"]):
        if sentence.strip():
            segs.append(sentence.strip())
    return segs


class E5Explainer:
    """Which parts of a profile are closest in meaning to the vacancy (same model as the e5 method)."""

    def __init__(self, vacancies):
        from sentence_transformers import SentenceTransformer
        self.model = SentenceTransformer(E5_MODEL, device="cpu", revision=E5_REVISION)
        self.vac = {v["id"]: v["text"] for v in vacancies}
        self.qcache = {}

    def nearest(self, vid, profile, top=2):
        if vid not in self.qcache:
            self.qcache[vid] = self.model.encode(["query: " + self.vac[vid]], normalize_embeddings=True)[0]
        segs = profile_segments(profile)
        emb = self.model.encode(["passage: " + s for s in segs], normalize_embeddings=True)
        sims = emb @ self.qcache[vid]
        order = np.argsort(-sims)[:top]
        return [(segs[i], float(sims[i])) for i in order]


# ---------------------------------------------------------------- report helpers

MISSING_GLOSS = set()


def gloss(term):
    """A Russian token or skill name with its English gloss in parentheses; other terms unchanged."""
    if not CYRILLIC.search(term):
        return term
    en = GLOSS.get(term) or GLOSS.get(term.lower())
    if en is None:
        MISSING_GLOSS.add(term)
        return term
    return f"{term} ({en})"


def fmt(x, digits=3):
    return f"{x:.{digits}f}"


def fmt_signed(x):
    """Signed, with a 4th decimal when 3 decimals would round to zero."""
    digits = 4 if abs(x) < 0.0005 else 3
    return ("+" if x >= 0 else "−") + fmt(abs(x), digits)


def ordinal(n):
    suffix = "th" if 10 <= n % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th")
    return f"{n}{suffix}"


def table(header, rows):
    lines = ["| " + " | ".join(header) + " |", "|" + "|".join("---" for _ in header) + "|"]
    lines += ["| " + " | ".join(str(c) for c in r) + " |" for r in rows]
    return "\n".join(lines)


def tokens_text(expl, n=6):
    toks = [t for t in expl["tokens"] if t["share"] >= 0.005][:n]
    return ", ".join(f"{gloss(t['display'])} {round(100 * t['share'])}%" for t in toks) or "no shared tokens"


def cell(text):
    return str(text).replace("|", "/").replace("\n", " ")


def intent(m, v):
    """Generation intent of a profile relative to vacancy v."""
    if m["target_vacancy"] == v:
        return TYPE_EN[m["type"]]
    if m["target_vacancy"] is None:
        return "background"
    return f"{TYPE_EN[m['type']]} for {m['target_vacancy']}"


# ---------------------------------------------------------------- main

def main():
    vacancies, grade, why, readable, runs = load()
    vids = [v["id"] for v in vacancies]
    vac = {v["id"]: v for v in vacancies}
    domain = {v["id"]: v["domain"] for v in vacancies}
    per = compute_metrics(grade, runs, vids)
    names = NAMES
    OUT.mkdir(exist_ok=True)

    # --- results/metrics.csv: method x vacancy x metric
    with open(OUT / "metrics.csv", "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["method", "run_file", "vacancy_id", "domain", "metric", "value"])
        for m, name in METHODS:
            for v in vids:
                for metric in METRICS + [f"judged@{k}" for k in KS]:
                    w.writerow([m, name, v, domain[v], metric, f"{per[m][v][metric]:.6f}"])

    groups = {"all 30": vids, "IT (v01–v20)": [v for v in vids if domain[v] == "it"],
              "finance (v21–v30)": [v for v in vids if domain[v] == "finance"]}
    avg = {g: {m: {k: mean([per[m][v][k] for v in vs]) for k in METRICS + ["judged@5", "judged@10"]} for m in names}
           for g, vs in groups.items()}

    # --- paired bootstrap of the difference to v1
    boot = bootstrap(per, vids)

    # --- results/metrics.md
    method_list = ", ".join(m + (f" (`{name}`, baseline)" if m == BASELINE else (f" (`{name}`)" if name != m else ""))
                            for m, name in METHODS)
    outside = [m for m in names if m not in POOL_METHODS]
    best_recall = mean([min(5, per[BASELINE][v]["relevant"]) / per[BASELINE][v]["relevant"] for v in vids])
    md = ["# First results of the ranking-method comparison", "",
          f"Generated by `analysis/evaluate.py` (seed {SEED}, {N_BOOT:,} bootstrap resamples). No number was edited by hand.", "",
          "**The relevance labels are LLM labels** (`annotation/llm_labels.csv`, protocol `annotation/LLM_PROTOCOL.md`). "
          "The author checked 80 of them blind; the agreement and the effect on these results are in `results/human_check.md`.", "",
          "## How the metrics are computed", "",
          f"- 30 vacancies, 360 profiles; every method ranks all profiles. Methods: {method_list} (`docs/METHODS.md`).",
          f"- A profile without a label counts as not relevant (label 0). The pool for labeling was built from the top-10 of {en_list(POOL_METHODS)} "
          "and the profiles generated as strong, near and paraphrase"
          + (f"; {en_list(outside)} {'has' if len(outside) == 1 else 'have'} unlabeled profiles in the top, so "
             + ("its" if len(outside) == 1 else "their") + " metrics may be too low." if outside else "."),
          "- nDCG@k: graded relevance 0–3, gain 2^label − 1, discount log2(rank + 1); the ideal order uses all labels of the vacancy.",
          "- Recall@5, MAP, MRR: a profile is relevant if its label is 2 or 3. MAP is the mean over vacancies of the average precision over the full ranking.",
          f"- Every vacancy has from {min(per[BASELINE][v]['relevant'] for v in vids)} to {max(per[BASELINE][v]['relevant'] for v in vids)} "
          f"relevant profiles, so Recall@5 cannot reach 1: its maximum averaged over the 30 vacancies is {fmt(best_recall)}.",
          "- Difference to v1: the mean over vacancies of (method − v1); 95% confidence interval: paired percentile bootstrap over vacancies.", ""]

    md += ["## Summary: mean over the 30 vacancies", ""]
    md.append(table(["Method"] + METRICS, [[m] + [fmt(avg["all 30"][m][k]) for k in METRICS] for m in names]))
    md += ["", "## Difference to the v1 baseline", ""]
    rows = []
    for m in names:
        if m == BASELINE:
            continue
        r = []
        for k in ("nDCG@5", "Recall@5"):
            d, lo, hi, up, down = boot[(m, k)]
            r += [fmt_signed(d), f"[{fmt_signed(lo)}; {fmt_signed(hi)}]", f"{up} / {down}"]
        rows.append([m] + r)
    md.append(table(["Method", "Δ nDCG@5", "95% CI", "better / worse than v1, vacancies",
                     "Δ Recall@5", "95% CI", "better / worse than v1, vacancies"], rows))
    md += ["", "## Share of labeled profiles in the top", "",
           "The share of profiles in a method's top-5 and top-10 that have a label, over all 30 vacancies. "
           f"The pool was built from {', '.join(POOL_METHODS)}, so for them it is 1.", ""]
    md.append(table(["Method", "top-5", "top-10"], [[m, fmt(avg["all 30"][m]["judged@5"], 2), fmt(avg["all 30"][m]["judged@10"], 2)] for m in names]))
    for g in ("IT (v01–v20)", "finance (v21–v30)"):
        md += ["", f"## {g[0].upper() + g[1:]}", ""]
        md.append(table(["Method"] + METRICS, [[m] + [fmt(avg[g][m][k]) for k in METRICS] for m in names]))
    first = {r["pair_id"]: int(r["llm_score"]) for r in read_csv(ROOT / "annotation/llm_labels.csv")}
    second = {r["pair_id"]: int(r["llm_score"]) for r in read_csv(ROOT / "annotation/llm_labels_rerun.csv")}
    qwk_rerun = quadratic_kappa([first[i] for i in second], [second[i] for i in second])
    meta_all = read_jsonl(ROOT / "data/profiles_meta.jsonl")
    n_par = sum(m["type"] == "paraphrase" for m in meta_all)
    n_trap = sum(m["type"] == "lexical_trap" for m in meta_all)
    n_trunc = json.loads((ROOT / "runs/methods_stats.json").read_text(encoding="utf-8"))["e5"]["vacancies_truncated"]
    md += ["", "## Limitations", "",
           f"- **The labels are LLM labels.** Relabeling {len(second)} pairs with the same model gave a quadratic weighted "
           f"kappa of {fmt(qwk_rerun, 2)} (`annotation/LLM_PROTOCOL.md`, section 9). This is the model's repeatability, "
           "not the correctness of the labels. The author checked 80 labels blind: `results/human_check.md`.",
           f"- **The pool is incomplete.** A profile outside the pool counts as not relevant. The pool was built from the top-10 of {en_list(POOL_METHODS)}"
           + (f", so {en_list(outside)} " + ("can" if len(outside) == 1 else "can")
              + " lose points for unlabeled profiles that are in fact relevant." if outside else "."),
           f"- **The profiles are synthetic.** {n_par + n_trap} of {len(meta_all)} profiles are built to test lexical matching: "
           f"the {n_par} paraphrases name the required skills differently from the vacancy, and the {n_trap} lexical traps repeat the "
           "vacancy's words without the key competence (`docs/DATA_SCHEMA.md`, section 3.1). In real resumes these shares may differ.",
           f"- **{len(vids)} vacancies** is a small sample: the confidence intervals are wide, and differences between methods other than v1 were not tested here.",
           f"- **e5 does not see the whole text** of {n_trunc} vacancies that are longer than the model's token limit (`docs/METHODS.md`, section 5)."]
    md += ["", "## nDCG@5 by vacancy", "",
           "Vacancy titles are quoted in Russian, as in the data.", ""]
    md.append(table(["Vacancy", "Relevant"] + names,
                    [[f"{v} {cell(vac[v]['title'])}", per[BASELINE][v]["relevant"]] + [fmt(per[m][v]["nDCG@5"], 2) for m in names] for v in vids]))
    md += ["", "All metrics for every vacancy: `results/metrics.csv`."]
    (OUT / "metrics.md").write_text("\n".join(md) + "\n", encoding="utf-8")

    # --- results/examples.md
    profiles = {p["id"]: p for p in read_jsonl(ROOT / "data/profiles.jsonl")}
    meta = {m["id"]: m for m in read_jsonl(ROOT / "data/profiles_meta.jsonl")}
    diff = {v: per["e5"][v]["nDCG@5"] - per[BASELINE][v]["nDCG@5"] for v in vids}
    better = [v for v in sorted(vids, key=lambda v: -diff[v]) if diff[v] > 0][:2]
    worse = [v for v in sorted(vids, key=lambda v: diff[v]) if diff[v] < 0][:2]

    # defence example: labelled paraphrase (grade >= 2) against a labelled lexical trap (grade <= 1)
    # that v1 puts higher; the largest label gap, then the largest v1 rank gap
    rank_of = {m: {v: {pid: i + 1 for i, pid in enumerate(runs[m][v])} for v in vids} for m in names}
    cands = []
    for v in vids:
        par = [p for p, x in meta.items() if x["type"] == "paraphrase" and x["target_vacancy"] == v]
        trap = [p for p, x in meta.items() if x["type"] == "lexical_trap" and x["target_vacancy"] == v]
        if not par or not trap:
            continue
        a, b = par[0], trap[0]
        if a in grade[v] and b in grade[v] and grade[v][a] >= RELEVANT and grade[v][b] < RELEVANT \
                and rank_of[BASELINE][v][b] < rank_of[BASELINE][v][a]:
            cands.append((grade[v][a] - grade[v][b], rank_of[BASELINE][v][a] - rank_of[BASELINE][v][b], v, a, b))
    cands.sort(reverse=True)

    needed = set()
    for v in better + worse:
        for m in (BASELINE, "e5"):
            needed.update((v, p) for p in runs[m][v][:5])
    if cands:
        _, _, dv, dp, dt = cands[0]
        needed.update({(dv, dp), (dv, dt)})
    v1x = v1_explanations(sorted(needed))
    e5x = E5Explainer(vacancies)

    def top5_table(v, m):
        rows = []
        for i, pid in enumerate(runs[m][v][:5]):
            g = grade[v].get(pid)
            if m == BASELINE:
                expl = "tokens: " + tokens_text(v1x[(v, pid)])
            else:
                expl = "; ".join(f"«{cell(s)}» ({fmt(c, 2)})" for s, c in e5x.nearest(v, profiles[pid]))
            rows.append([i + 1, pid, cell(profiles[pid]["title"]), "—" if g is None else g,
                         cell(why[v].get(pid, "not labeled")), intent(meta[pid], v), expl])
        return table(["Rank", "Profile", "Job title", "Label", "LLM rationale", "Intent", "Why here"], rows)

    ex = ["# Error analysis: e5 versus v1", "",
          "Generated by `analysis/evaluate.py`. Labels and rationales come from `annotation/llm_labels.csv` (LLM labels). "
          "\"Intent\" is the profile type from `data/profiles_meta.jsonl`; the annotators did not see it. The type refers to the vacancy "
          "the profile was generated for: \"strong for v25\" in the ranking of another vacancy means a profile generated as strong for v25.", "",
          "The data are quoted in Russian, as they are: vacancy titles and texts, profile job titles and texts, LLM rationales. "
          "Russian tokens and skill names have an English gloss in parentheses (`analysis/gloss_en.py`).", "",
          "How to read the column \"Why here\":", "",
          "- **v1**: tokens shared by the vacancy and the profile after the engine's own tokenizer and synonyms; the percentage is the "
          "token's share of the cosine similarity of the TF vectors, which is the basis of the v1 score (`analysis/v1_explain.js`). "
          "On top of the cosine, v1 applies the grade multiplier and adds bonuses.",
          "- **e5**: the two profile phrases closest in meaning to the vacancy text, and their cosine similarity in the same model "
          "(`intfloat/multilingual-e5-base`). The method compares the whole profile, so this is an approximate explanation.", ""]
    for title, chosen in (("e5 clearly better than v1 on nDCG@5", better), ("e5 worse than v1 on nDCG@5", worse)):
        ex += [f"## {title}", ""]
        if len(chosen) < 2:
            ex += [f"Fewer than two such vacancies: {len(chosen)}.", ""]
        for v in chosen:
            ex += [f"### {v}: {vac[v]['title']}", "",
                   f"nDCG@5: v1 {fmt(per[BASELINE][v]['nDCG@5'])}, e5 {fmt(per['e5'][v]['nDCG@5'])} "
                   f"(difference {'+' if diff[v] >= 0 else ''}{fmt(diff[v])}). Relevant profiles (label 2–3): {per[BASELINE][v]['relevant']}.", "",
                   "**Top-5 of v1**", "", top5_table(v, BASELINE), "", "**Top-5 of e5**", "", top5_table(v, "e5"), ""]

    ex += ["## Example for the defence: paraphrase versus lexical trap", ""]
    if not cands:
        ex += ["There is no vacancy where v1 ranks a labeled paraphrase (label 2–3) below a labeled lexical trap (label 0–1).", ""]
    else:
        _, _, v, a, b = cands[0]
        ex += [f"Chosen by the script: out of {len(cands)} vacancies where the paraphrase got label 2–3, the lexical trap got 0–1 "
               "and v1 ranks the trap higher, it takes the one with the largest label gap, then the largest gap in v1 ranks.", "",
               f"### {v}: {vac[v]['title']}", "", "Vacancy text (as the methods receive it):", "",
               "> " + vac[v]["text"].replace("\n", "\n> "), "",
               "**Ranks in the methods' output** (out of 360):", ""]
        ex.append(table(["Profile", "Intent", "LLM label"] + names,
                        [[pid, intent(meta[pid], v), grade[v][pid]] + [rank_of[m][v][pid] for m in names] for pid in (a, b)]))
        for pid, label in ((a, "Strong candidate, skills named differently"), (b, "Lexical trap")):
            mt = meta[pid]
            ex += ["", f"#### {pid}: {label}", "",
                   f"LLM label: **{grade[v][pid]}** — «{why[v][pid]}».", "", "```", readable[v][pid], "```", "",
                   f"- v1: cosine {fmt(v1x[(v, pid)]['cosine'])}, tokens: {tokens_text(v1x[(v, pid)], 10)}.",
                   "- e5, closest in meaning: " + "; ".join(f"«{s}» ({fmt(c, 2)})" for s, c in e5x.nearest(v, profiles[pid], 3)) + "."]
            if mt["type"] == "paraphrase":
                ex.append("- How the profile names the vacancy's required skills: " + "; ".join(
                    f"{gloss(skill)} → {'«' + x['text'] + '»' if x['as'] == 'alt' else 'task «' + x['text'] + '»'}"
                    for skill, x in mt["paraphrased"].items()) + ".")
            else:
                ex.append("- What the profile lacks (key skills of the role): " + ", ".join(gloss(s) for s in mt["lacks"]) + ".")
        ra, rb = rank_of[BASELINE][v][a], rank_of[BASELINE][v][b]
        right = [m for m in names if rank_of[m][v][a] < rank_of[m][v][b]]
        ex += ["", "**Conclusion.** "
               f"v1 ranks the lexical trap {ordinal(rb)} and the strong candidate {ordinal(ra)}. The basis of the v1 score is the cosine "
               f"of the TF vectors of the vacancy and the profile: {fmt(v1x[(v, b)]['cosine'])} for the trap and {fmt(v1x[(v, a)]['cosine'])} "
               "for the strong candidate. The trap repeats the words of the vacancy, while the strong candidate names the required skills "
               "with other words, so the tokens it shares with the vacancy do not include their names. "
               f"e5 also ranks the trap higher: {ordinal(rank_of['e5'][v][b])}, and the strong candidate {ordinal(rank_of['e5'][v][a])}. "
               + (f"Methods that rank the strong candidate above the trap: {', '.join(right)}. " if right
                  else "No method ranks the strong candidate above the trap. ")
               + "The annotator rated the candidate who covers the required skills in other words higher than the candidate "
               "who repeats the vacancy's words without the key competence. A ranking method should put the first one higher.", ""]
        if rank_of["e5"][v][a] < rank_of["e5"][v][b]:
            raise SystemExit("defence example: e5 orders this pair correctly; the conclusion text above assumes it does not")
    if MISSING_GLOSS:
        raise SystemExit("analysis/gloss_en.py has no English gloss for: " + json.dumps(sorted(MISSING_GLOSS), ensure_ascii=False))
    (OUT / "examples.md").write_text("\n".join(ex) + "\n", encoding="utf-8")

    # --- console summary
    print(f"metrics for {len(names)} methods x {len(vids)} vacancies -> results/metrics.csv, metrics.md, examples.md")
    for m in names:
        a = avg["all 30"][m]
        print(f"{m:6s} " + "  ".join(f"{k} {a[k]:.3f}" for k in METRICS) + f"  judged@5 {a['judged@5']:.2f} judged@10 {a['judged@10']:.2f}")
    for (m, k), (d, lo, hi, up, down) in boot.items():
        if k in ("nDCG@5", "Recall@5"):
            print(f"{m:6s} Δ{k} {d:+.3f} [{lo:+.3f}; {hi:+.3f}]  better/worse {up}/{down}")
    print("e5 better:", [(v, round(diff[v], 3)) for v in better], "worse:", [(v, round(diff[v], 3)) for v in worse])
    print("defence candidates:", [(c[2], c[3], c[4], c[0], c[1]) for c in cands])


if __name__ == "__main__":
    main()
