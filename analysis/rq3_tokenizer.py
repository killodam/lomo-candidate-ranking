"""RQ3: the fixed tokenizer and the dictionary ablations of v1.

Usage:
    .venv/bin/python analysis/rq3_tokenizer.py

Inputs: annotation/llm_labels.csv and annotation/pool.csv (through
evaluate.load), runs/backend_deterministic_v1*.jsonl (v1 and its four RQ3
variants, harness/adapters/index.js), data/profiles_meta.jsonl (generation
type of each profile), and the token changes from analysis/v1_diagnostics.js.
Outputs: results/rq3_tokenizer.csv and results/rq3_tokenizer.md. Every number
in these files comes from this script.

Same conventions as analysis/evaluate.py: same labels, a profile without a
label is not relevant, same metrics, and the paired bootstrap over vacancies
with SEED and N_BOOT. The resample indices depend only on SEED, N_BOOT and the
number of vacancies, so the 30-vacancy interval uses the same draws as
results/metrics.md.

analysis/v1_errors.py imports VARIANTS, load_variants() and diagnostics()
from here.
"""

import csv
import json
import subprocess

import numpy as np

import evaluate as E
from evaluate import KS, METRICS, N_BOOT, ROOT, SEED, fmt, fmt_signed, mean, metrics_for, read_jsonl, table

VARIANTS = [  # short name, file in runs/, what it is
    ("v1", "backend_deterministic_v1", "the baseline, unchanged"),
    ("v1-fixtok", "backend_deterministic_v1_fixtok", "v1 with the fixed tokenizer"),
    ("v1-nosyn", "backend_deterministic_v1_nosyn", "v1 without the SYNONYMS dictionary"),
    ("v1-noimpl", "backend_deterministic_v1_noimpl", "v1 without the IMPLIED dictionary"),
    ("v1-nodict", "backend_deterministic_v1_nodict", "v1 without both dictionaries"),
]
NAMES = [m for m, _, _ in VARIANTS]
BASELINE = "v1"
BOOT_METRICS = ["nDCG@5", "Recall@5"]
TYPES = ["strong", "near", "adjacent", "paraphrase", "lexical_trap", "background"]
OUT = ROOT / "results"


def load_variants():
    """Vacancies, labels grade[vacancy][profile], rationales, the runs of v1 and its variants, profile
    metadata, and the runs of the methods of results/metrics.md (tfidf, bm25, e5)."""
    vacancies, grade, why, _readable, other = E.load()
    runs = {}
    for short, name, _ in VARIANTS:
        recs = {r["vacancy_id"]: [x["profile_id"] for x in sorted(r["ranked"], key=lambda x: x["rank"])]
                for r in read_jsonl(ROOT / "runs" / f"{name}.jsonl")}
        if set(recs) != {v["id"] for v in vacancies}:
            raise SystemExit(f"runs/{name}.jsonl does not cover all vacancies; run: node harness/run.js --engine rq3")
        runs[short] = recs
    meta = {m["id"]: m for m in read_jsonl(ROOT / "data/profiles_meta.jsonl")}
    return vacancies, grade, why, runs, meta, other


def diagnostics(pairs=(), texts=()):
    """Output of analysis/v1_diagnostics.js for the given (vacancy, profile) pairs and texts."""
    payload = json.dumps({"pairs": [{"vacancy_id": v, "profile_id": p} for v, p in pairs], "texts": list(texts)})
    done = subprocess.run(["node", str(ROOT / "analysis/v1_diagnostics.js")], input=payload, capture_output=True,
                          text=True, check=True, cwd=ROOT)
    return json.loads(done.stdout)


def paired_bootstrap(per, vids, methods, metrics):
    """(method - v1) over the vacancies vids, as evaluate.bootstrap: same seed, same draws for the same number of vacancies."""
    rng = np.random.default_rng(SEED)
    idx = rng.integers(0, len(vids), size=(N_BOOT, len(vids)))
    out = {}
    for m in methods:
        if m == BASELINE:
            continue
        for k in metrics:
            d = np.array([per[m][v][k] - per[BASELINE][v][k] for v in vids])
            lo, hi = np.percentile(d[idx].mean(axis=1), [2.5, 97.5])
            out[(m, k)] = (float(d.mean()), float(lo), float(hi), int(np.sum(d > 0)), int(np.sum(d < 0)))
    return out


def signed(x):
    return "0" if x == 0 else fmt_signed(x)


def ci_text(b):
    if b[3] == 0 and b[4] == 0:
        return "0 (no vacancy changed)"
    return f"{signed(b[0])} [{signed(b[1])}; {signed(b[2])}]"


def excludes_zero(b):
    return b[1] > 0 or b[2] < 0


def type_of(meta, pid, vid):
    """Generation type of a profile for vacancy vid; None if it was generated for another vacancy."""
    m = meta[pid]
    if m["target_vacancy"] is None:
        return "background"
    return m["type"] if m["target_vacancy"] == vid else None


def main():
    vacancies, grade, _why, runs, meta, other = load_variants()
    vids = [v["id"] for v in vacancies]
    domain = {v["id"]: v["domain"] for v in vacancies}
    per = {m: {v: metrics_for(runs[m][v], grade[v]) for v in vids} for m in NAMES}
    # Condensed rankings: profiles without a label are skipped (sensitivity check).
    per_judged = {m: {v: metrics_for([p for p in runs[m][v] if p in grade[v]], grade[v]) for v in vids} for m in NAMES}
    groups = {"all 30": vids, "IT (v01–v20)": [v for v in vids if domain[v] == "it"],
              "finance (v21–v30)": [v for v in vids if domain[v] == "finance"]}
    boot = {g: paired_bootstrap(per, vs, NAMES, BOOT_METRICS) for g, vs in groups.items()}
    diag = diagnostics()
    changes = diag["token_changes"]
    OUT.mkdir(exist_ok=True)

    # --- results/rq3_tokenizer.csv: variant x vacancy x metric
    run_file = {m: name for m, name, _ in VARIANTS}
    with open(OUT / "rq3_tokenizer.csv", "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["method", "run_file", "vacancy_id", "domain", "metric", "value"])
        for m in NAMES:
            for v in vids:
                for metric in METRICS + [f"judged@{k}" for k in KS]:
                    w.writerow([m, run_file[m], v, domain[v], metric, f"{per[m][v][metric]:.6f}"])

    avg = {m: {k: mean([per[m][v][k] for v in vids]) for k in METRICS + ["judged@5", "judged@10"]} for m in NAMES}
    avg_judged = {m: {k: mean([per_judged[m][v][k] for v in vids]) for k in METRICS} for m in NAMES}

    # --- what the fixed tokenizer changes
    vch, pch = changes["vacancies"], changes["profiles"]
    n_vac_changed = sum(1 for c in vch.values() if c["added"] or c["removed"])
    n_prof_changed = sum(1 for c in pch.values() if c["added"] or c["removed"])
    tech_vac = {v: vch[v]["tech_added"] for v in vids if vch[v]["tech"]}

    md = ["# RQ3: the tokenizer and the dictionaries of v1", "",
          f"Generated by `analysis/rq3_tokenizer.py` (seed {SEED}, {N_BOOT:,} bootstrap resamples). No number was edited by hand.", "",
          "Same data, pool, LLM labels and metrics as `results/metrics.md`: 30 vacancies, 360 profiles, labels 0–3 from "
          "`annotation/llm_labels.csv`, a profile without a label counts as not relevant. The error analysis of v1 is in "
          "`results/v1_errors.md`.", "",
          "## Variants", "",
          table(["Variant", "Run file", "What it is"], [[m, f"`runs/{n}.jsonl`", d] for m, n, d in VARIANTS]), "",
          "- **v1-fixtok** runs `engines/backend_deterministic_v1_fixtok.js`. It is the v1 file with a new tokenizer and "
          "nothing else; `harness/selftest.js` checks that the rest of the file is the same text as v1. The new tokenizer "
          "keeps C#, C++, F# and .NET as `csharp`, `cpp`, `fsharp`, `dotnet` (v1 turned «C#» into «c» and dropped it), "
          "makes one token of «Node.js», «node.js», «NodeJS» (`nodejs`; also «Next.js» → `nextjs`, «Vue.js» → `vue`), "
          "turns «1С» typed with a Cyrillic «С» into `1c`, the spelling of the finance cluster (v1 gives `1с`, which matches "
          "neither the cluster nor «1C» in Latin), and splits words at hyphens: «Python-разработчик» ("
          "\"Python developer\") gives `python` and `разработчик` instead of one token `python-разработчик`.",
          "- **v1-nosyn**, **v1-noimpl**, **v1-nodict** run the unchanged v1 file; the harness empties the dictionary "
          "`SYNONYMS` (for example «питон» → `python`, `k8s` → `kubernetes`), `IMPLIED` (for example `django` adds "
          "`python` and `backend` with weight 0.6) or both, in memory (`harness/adapters/v1_ablations.js`). The "
          "tokenizer of these three is the v1 tokenizer.", "",
          f"The fixed tokenizer changes the token set of {n_vac_changed} of 30 vacancy texts and {n_prof_changed} of 360 "
          f"profile texts. Hyphens cause most of it: {sum(c['hyphen'] for c in vch.values())} vacancies and "
          f"{sum(c['hyphen'] for c in pch.values())} profiles have a hyphenated word. C#, F#, C++, .NET, a «.js» name or a Cyrillic «1С» "
          f"change the tokens of {sum(c['tech'] for c in vch.values())} vacancies and {sum(c['tech'] for c in pch.values())} "
          "profiles; the new tokens in these vacancies: "
          + "; ".join(f"{v} `{'`, `'.join(ts)}`" for v, ts in tech_vac.items()) + ".", "",
          "## Mean over 30 vacancies", "",
          "nDCG@5 and nDCG@10: how good the order of the first 5 (10) profiles is, where a label 3 counts more than a 2. "
          "Recall@5: the share of all relevant profiles (label 2 or 3) that are in the first 5. MAP: the precision at "
          "every relevant profile, averaged, so it looks at the whole list. MRR: 1 / position of the first relevant "
          "profile. judged@k: the share of the first k profiles that have a label.", "",
          table(["Variant"] + METRICS + ["judged@5", "judged@10"],
                [[m] + [fmt(avg[m][k]) for k in METRICS + ["judged@5", "judged@10"]] for m in NAMES]), "",
          "**Unlabeled profiles.** The pool was built from the top-10 of v1, bm25 and e5 (`README.md`, section Data), "
          "so the variants can put profiles without a label into their top. They count as not relevant, so the metrics of "
          "the variants can be too low. The check below skips the unlabeled profiles (each ranking keeps only the labeled "
          "profiles, in its own order); if a conclusion holds in both tables, the unlabeled profiles do not drive it.", "",
          table(["Variant"] + METRICS, [[m] + [fmt(avg_judged[m][k]) for k in METRICS] for m in NAMES]), "",
          "## Difference from v1 with a 95% interval", "",
          f"Paired bootstrap over vacancies: {N_BOOT:,} resamples, seed {SEED}, percentile interval. Better / worse: "
          "vacancies where the variant is above / below v1. An interval that excludes zero means a difference that is "
          "unlikely to come from the choice of vacancies.", ""]
    for g, vs in groups.items():
        md += [f"**{g}**", ""]
        rows = []
        for m in NAMES[1:]:
            row = [m]
            for k in BOOT_METRICS:
                b = boot[g][(m, k)]
                row += [fmt(mean([per[m][v][k] for v in vs])), ci_text(b), f"{b[3]} / {b[4]}"]
            rows.append(row)
        v1row = ["v1"] + sum([[fmt(mean([per["v1"][v][k] for v in vs])), "—", "—"] for k in BOOT_METRICS], [])
        md += [table(["Variant"] + sum([[k, f"{k} − v1, 95% CI", "better / worse"] for k in BOOT_METRICS], []),
                     [v1row] + rows), ""]

    # --- profile types
    ranks = {m: {t: [] for t in TYPES} for m in NAMES}
    for m in NAMES:
        for v in vids:
            for i, pid in enumerate(runs[m][v]):
                t = type_of(meta, pid, v)
                if t is not None:
                    ranks[m][t].append(i + 1)
    counts = {t: len(ranks["v1"][t]) for t in TYPES}
    md += ["## By profile type", "",
           "Each vacancy has 9 profiles generated for it (3 strong, 2 near, 2 adjacent, 1 paraphrase, 1 lexical trap) and "
           "90 background profiles shared by all vacancies (`docs/DATA_SCHEMA.md`, section 3). The type is the intent of the "
           "generator, not a label: the methods do not see it. Paraphrase = a strong candidate who names the required skills "
           "in other words; lexical trap = many words in common with the vacancy, but no key competence. For each type: the "
           "rank of these profiles in the ranking of their own vacancy (all 360 profiles). For strong, near and paraphrase "
           "a lower rank is better; for lexical trap and background a higher rank is better.", "",
           "**Mean rank**", "",
           table(["Type", "Profiles × vacancies"] + NAMES,
                 [[E.TYPE_EN[t], counts[t]] + [f"{mean(ranks[m][t]):.1f}" for m in NAMES] for t in TYPES]), "",
           "**Share in the top-10**", "",
           table(["Type"] + NAMES,
                 [[E.TYPE_EN[t]] + [fmt(mean([r <= 10 for r in ranks[m][t]])) for m in NAMES] for t in TYPES]), ""]

    # --- generated summary
    def verdict(m, k):
        parts = []
        for g in groups:
            b = boot[g][(m, k)]
            note = "" if b[3] == 0 and b[4] == 0 else (" (excludes zero)" if excludes_zero(b) else " (includes zero)")
            parts.append(f"{g} {ci_text(b)}{note}")
        return f"{k} − v1: " + "; ".join(parts)

    md += ["## Summary", ""]
    for m in NAMES[1:]:
        md.append(f"- **{m}**. {verdict(m, 'nDCG@5')}. {verdict(m, 'Recall@5')}. "
                  f"Mean rank of the paraphrase profiles {mean(ranks['v1']['paraphrase']):.1f} → {mean(ranks[m]['paraphrase']):.1f}, "
                  f"of the lexical traps {mean(ranks['v1']['lexical_trap']):.1f} → {mean(ranks[m]['lexical_trap']):.1f}.")
    md += ["", "For comparison, the other methods on the same labels (`results/metrics.md`): "
           + ", ".join(f"{m} nDCG@5 {fmt(mean([metrics_for(other[m][v], grade[v])['nDCG@5'] for v in vids]))}"
                       for m in ("tfidf", "bm25", "e5")) + ".", ""]
    (OUT / "rq3_tokenizer.md").write_text("\n".join(md), encoding="utf-8")

    for m in NAMES[1:]:
        print(f"{m:10s} " + "  ".join(f"{k} {avg[m][k]:.3f} (Δ {ci_text(boot['all 30'][(m, k)])})" for k in BOOT_METRICS))
    print("-> results/rq3_tokenizer.csv, results/rq3_tokenizer.md")


if __name__ == "__main__":
    main()
