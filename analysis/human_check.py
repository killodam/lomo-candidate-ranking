"""Human check of the LLM relevance labels: agreement and a sensitivity analysis.

Usage:
    .venv/bin/python analysis/human_check.py

Inputs: annotation/human_check.csv (pair_id, human_score: the author's blind
scores 0-3 for 80 pool pairs), annotation/llm_labels.csv, annotation/pool.csv,
runs/<method>.jsonl, data/vacancies.jsonl. Output: results/human_check.md.
Every number in it comes from this script.

Sample (selected by analysis/select_human_check.js, seed 20261204;
reproduce.sh checks that it gives exactly the pairs of human_check.csv, and
the composition is checked below): 50 pairs of the 118 whose LLM rationale
contains "сомнение" ("doubt"), and 30 pairs of the other 384, 8, 7, 7, 8 with
LLM labels 0, 1, 2, 3.

Agreement (all 80 pairs, the doubtful pairs, the other pairs): exact match,
match within +-1, quadratic weighted Cohen's kappa with a 95% percentile
bootstrap interval over pairs, 4x4 confusion matrix, agreement on binary
relevance (label >= 2) with Cohen's kappa. One more row reweights the two
strata to their sizes in the pool.

Sensitivity: the author's labels replace the LLM labels of these 80 pairs, and
all metrics of all methods are recomputed with the functions and the bootstrap
draws of analysis/evaluate.py.
"""

import copy

import numpy as np

from evaluate import (BASELINE, METRICS, N_BOOT, NAMES, RELEVANT, ROOT, SEED, bootstrap, compute_metrics,
                      fmt, fmt_signed, kappa_from_matrix, load, mean, read_csv, table)

DOUBT_PREFIX = "сомнение"  # how the LLM marked a doubtful pair (Russian, as in the data)
EXPECTED = {"doubt": 50, "other": 30, "other_by_llm_label": {0: 8, 1: 7, 2: 7, 3: 8}}
K = 4
OUT_FILE = ROOT / "results/human_check.md"


# ---------------------------------------------------------------- agreement

def confusion(llm, human, weights=None):
    o = np.zeros((K, K))
    for i, (a, b) in enumerate(zip(llm, human)):
        o[a, b] += 1 if weights is None else weights[i]
    return o


def binary(o):
    """2x2 matrix (not relevant, relevant) from a 4x4 matrix."""
    b = np.zeros((2, 2))
    for i in range(K):
        for j in range(K):
            b[int(i >= RELEVANT), int(j >= RELEVANT)] += o[i, j]
    return b


def agreement(llm, human, weights=None):
    llm, human = np.array(llm), np.array(human)
    w = np.ones(len(llm)) if weights is None else np.array(weights, dtype=float)
    o = confusion(llm, human, w)
    b = binary(o)
    return {
        "n": len(llm),
        "exact": float(np.sum(w * (llm == human)) / w.sum()),
        "within1": float(np.sum(w * (np.abs(llm - human) <= 1)) / w.sum()),
        "qwk": kappa_from_matrix(o, quadratic=True),
        "binary": float(np.trace(b) / b.sum()),
        "binary_kappa": kappa_from_matrix(b, quadratic=False),
        "matrix": o,
        "bmatrix": b,
    }


def qwk_interval(llm, human):
    """Percentile 95% interval of the quadratic weighted kappa, bootstrap over pairs."""
    llm, human = np.array(llm), np.array(human)
    rng = np.random.default_rng(SEED)
    idx = rng.integers(0, len(llm), size=(N_BOOT, len(llm)))
    values = np.array([kappa_from_matrix(confusion(llm[i], human[i]), quadratic=True) for i in idx])
    undefined = int(np.isnan(values).sum())
    lo, hi = np.nanpercentile(values, [2.5, 97.5])
    return float(lo), float(hi), undefined


# ---------------------------------------------------------------- report helpers

def frac(x, n=None, total=None):
    return fmt(x) + (f" ({n}/{total})" if n is not None else "")


def order(avg, metric):
    """Methods from best to worst on one metric; '=' marks an exact tie."""
    ms = sorted(NAMES, key=lambda m: -avg[m][metric])
    out = ms[0]
    for prev, m in zip(ms, ms[1:]):
        out += (" = " if abs(avg[prev][metric] - avg[m][metric]) < 1e-12 else " > ") + m
    return out


def sign(x):
    return "+" if x > 0 else ("−" if x < 0 else "0")


def excludes_zero(lo, hi):
    return lo > 0 or hi < 0


# ---------------------------------------------------------------- main

def main():
    vacancies, grade_llm, why, _, runs = load()
    vids = [v["id"] for v in vacancies]
    pool = {r["pair_id"]: r for r in read_csv(ROOT / "annotation/pool.csv")}
    llm_rows = {r["pair_id"]: r for r in read_csv(ROOT / "annotation/llm_labels.csv")}
    human_rows = read_csv(ROOT / "annotation/human_check.csv")

    # --- input checks: every pair once, in the pool, scores 0..3, the stated composition
    ids = [r["pair_id"] for r in human_rows]
    if len(ids) != len(set(ids)):
        raise SystemExit("human_check.csv: a pair_id appears twice")
    if not set(ids) <= set(pool):
        raise SystemExit("human_check.csv: pair_id not in annotation/pool.csv: " + ", ".join(sorted(set(ids) - set(pool))))
    human = {r["pair_id"]: int(r["human_score"]) for r in human_rows}
    if any(s not in range(K) for s in human.values()):
        raise SystemExit("human_check.csv: human_score must be 0..3")
    llm = {p: int(r["llm_score"]) for p, r in llm_rows.items()}
    is_doubt = {p: r["rationale"].strip().lower().startswith(DOUBT_PREFIX) for p, r in llm_rows.items()}
    strata = {"doubt": [p for p in ids if is_doubt[p]], "other": [p for p in ids if not is_doubt[p]]}
    pool_strata = {"doubt": [p for p in llm if is_doubt[p]], "other": [p for p in llm if not is_doubt[p]]}
    other_by_label = {g: sum(llm[p] == g for p in strata["other"]) for g in range(K)}
    if len(strata["doubt"]) != EXPECTED["doubt"] or len(strata["other"]) != EXPECTED["other"] \
            or other_by_label != EXPECTED["other_by_llm_label"]:
        raise SystemExit(f"human_check.csv: composition differs from the documented sample: doubt {len(strata['doubt'])}, "
                         f"other {len(strata['other'])}, other by LLM label {other_by_label}")

    # --- agreement
    groups = [("all checked pairs", ids), ("doubtful pairs", strata["doubt"]), ("other pairs", strata["other"])]
    agree = {}
    for name, ps in groups:
        a = agreement([llm[p] for p in ps], [human[p] for p in ps])
        a["ci"] = qwk_interval([llm[p] for p in ps], [human[p] for p in ps])
        a["pairs"] = ps
        agree[name] = a
    # reweighted to the pool: doubtful pairs by 118/50, other pairs by LLM label (pool count / checked count)
    weights = []
    for p in ids:
        if is_doubt[p]:
            weights.append(len(pool_strata["doubt"]) / len(strata["doubt"]))
        else:
            g = llm[p]
            weights.append(sum(llm[q] == g for q in pool_strata["other"]) / other_by_label[g])
    pool_est = agreement([llm[p] for p in ids], [human[p] for p in ids], weights)

    # --- sensitivity: author's labels in place of the LLM labels
    grade_mix = copy.deepcopy(grade_llm)
    changed = []
    for p in ids:
        v, pid = pool[p]["vacancy_id"], pool[p]["profile_id"]
        if grade_llm[v][pid] != llm[p]:
            raise SystemExit(f"{p}: label in llm_labels.csv and in the loaded grades differ")
        grade_mix[v][pid] = human[p]
        if human[p] != llm[p]:
            changed.append((p, v, pid))
    for v in vids:
        if not any(g >= RELEVANT for g in grade_mix[v].values()):
            raise SystemExit(f"{v}: no relevant profile left after the replacement")
    per = {"llm": compute_metrics(grade_llm, runs, vids), "mix": compute_metrics(grade_mix, runs, vids)}
    avg = {s: {m: {k: mean([per[s][m][v][k] for v in vids]) for k in METRICS} for m in NAMES} for s in per}
    boot = {s: bootstrap(per[s], vids) for s in per}
    rel_changed = [v for v in vids if per["llm"][BASELINE][v]["relevant"] != per["mix"][BASELINE][v]["relevant"]]
    in_top = {}
    for m in NAMES:
        top10 = {(v, pid) for v in vids for pid in runs[m][v][:10]}
        top5 = {(v, pid) for v in vids for pid in runs[m][v][:5]}
        checked = [(pool[p]["vacancy_id"], pool[p]["profile_id"]) for p in ids]
        in_top[m] = (sum(x in top5 for x in checked), sum(x in top10 for x in checked),
                     sum((v, pid) in top10 for _, v, pid in changed))

    # --- report
    n_boot = f"{N_BOOT:,}"
    md = ["# Human check of the LLM labels", "",
          f"Generated by `analysis/human_check.py` (seed {SEED}, {n_boot} bootstrap resamples). No number was edited by hand.", "",
          "## Sample", "",
          "The author scored 80 pool pairs blind, without seeing the LLM labels or rationales, on the same 0–3 scale and with "
          "the same instruction (`annotation/INSTRUCTION.md`). The scores are in `annotation/human_check.csv`. "
          f"The pairs were selected at random by `analysis/select_human_check.js` (a linear congruential generator, seed {SEED}): "
          "50 doubtful pairs taken in turn from each vacancy and 30 other pairs, 8, 7, 7 and 8 with LLM label 0, 1, 2 and 3. "
          "`reproduce.sh` checks that the script selects exactly the pairs of `annotation/human_check.csv`, in the same order. "
          "A pair is \"doubtful\" if the LLM rationale contains «сомнение» (\"doubt\"); in all 118 such pairs it starts with «сомнение:».", ""]
    rows = []
    for key, label in (("doubt", "doubtful"), ("other", "other")):
        rows.append([label, len(pool_strata[key]), len(strata[key])] + [sum(llm[p] == g for p in strata[key]) for g in range(K)])
    rows.append(["all", len(llm), len(ids)] + [sum(llm[p] == g for p in ids) for g in range(K)])
    md.append(table(["Pairs", "In the pool", "Checked", "LLM label 0", "LLM label 1", "LLM label 2", "LLM label 3"], rows))
    md += ["", "The sample over-represents doubtful pairs, and among the other pairs it evens out the LLM labels. So the 80 pairs "
           "are not a random sample of the pool: the agreement is reported for each group separately, and the last row of the "
           "agreement table reweights the groups to the pool (doubtful pairs by 118/50, other pairs by the pool count of their "
           "LLM label divided by the checked count).", ""]

    md += ["## Agreement between the author and the LLM", ""]
    rows = []
    for name, _ in groups:
        a = agree[name]
        n = a["n"]
        lo, hi, undefined = a["ci"]
        rows.append([name, n, frac(a["exact"], int(round(a["exact"] * n)), n), frac(a["within1"], int(round(a["within1"] * n)), n),
                     fmt(a["qwk"]), f"[{fmt(lo)}; {fmt(hi)}]" + (f" ({undefined} undefined)" if undefined else ""),
                     frac(a["binary"], int(round(a["binary"] * n)), n), fmt(a["binary_kappa"])])
    rows.append([f"pool estimate ({len(ids)} pairs reweighted to {len(llm)})", len(llm), fmt(pool_est["exact"]), fmt(pool_est["within1"]), fmt(pool_est["qwk"]),
                 "—", fmt(pool_est["binary"]), fmt(pool_est["binary_kappa"])])
    md.append(table(["Pairs", "n", "Exact", "Within ±1", "QWK", "QWK 95% CI", "Binary agreement", "Binary κ"], rows))
    md += ["", "- **QWK**: Cohen's kappa with quadratic weights on the 0–3 scale. **95% CI**: percentile bootstrap over the pairs of "
           f"the group, {n_boot} resamples, seed {SEED}.",
           "- **Binary agreement**: both say relevant (label 2 or 3) or both say not relevant; relevance is defined as in the "
           "metrics. **Binary κ**: Cohen's kappa on this 2×2 table.", ""]
    rows = []
    for name, _ in groups:
        a = agree[name]
        ps = a["pairs"]
        d = [human[p] - llm[p] for p in ps]
        b = a["bmatrix"]
        rows.append([name, sum(x > 0 for x in d), sum(x == 0 for x in d), sum(x < 0 for x in d), fmt_signed(mean(d)),
                     int(b[1, 0]), int(b[0, 1])])
    md.append(table(["Pairs", "Author higher", "Equal", "Author lower", "Mean (author − LLM)",
                     "Relevant for the LLM only", "Relevant for the author only"], rows))
    d_all = [human[p] - llm[p] for p in ids]
    b_all = agree["all checked pairs"]["bmatrix"]
    up, down = sum(x > 0 for x in d_all), sum(x < 0 for x in d_all)
    md += ["", f"Where the two disagree, the author's label is higher in {up} pairs and lower in {down}. "
           + ("So the LLM labels are stricter than the author's. " if up > down else
              "So the LLM labels are more lenient than the author's. " if down > up else "")
           + (f"Relevant for the LLM only: {int(b_all[1, 0])} pairs; " if b_all[1, 0] else "No pair is relevant for the LLM only; ")
           + f"relevant for the author only: {int(b_all[0, 1])}."]

    md += ["", "## Confusion matrices", "", "Rows: LLM label. Columns: the author's label. The diagonal is exact agreement.", ""]
    for name, _ in groups:
        o = agree[name]["matrix"]
        md += [f"### {name[0].upper() + name[1:]} ({agree[name]['n']})", ""]
        md.append(table(["LLM \\ author", "0", "1", "2", "3", "Total"],
                        [[f"**{i}**"] + [int(o[i, j]) for j in range(K)] + [int(o[i].sum())] for i in range(K)]
                        + [["Total"] + [int(o[:, j].sum()) for j in range(K)] + [int(o.sum())]]))
        md.append("")

    md += ["## Sensitivity analysis", "",
           f"The author's labels replace the LLM labels for the 80 checked pairs; {len(changed)} of them differ. "
           "Everything else is as in `results/metrics.md`: the same pool, the same metrics and the same bootstrap "
           f"({n_boot} resamples of the 30 vacancies, seed {SEED}; the resamples are identical for both sets of labels). "
           f"The number of relevant profiles changes in {len(rel_changed)} of 30 vacancies.", ""]
    md.append(table(["Method", "Checked pairs in the top-5", "Checked pairs in the top-10", "Changed labels in the top-10"],
                    [[m] + list(in_top[m]) for m in NAMES]))
    md += ["", "Counts are over all 30 vacancies (30 × 5 and 30 × 10 positions).", "",
           "### Mean over the 30 vacancies", "",
           "\"LLM\": the LLM labels, as in `results/metrics.md`. \"LLM + author\": the same labels with the author's labels for the 80 checked pairs.", ""]
    header = ["Method"]
    for k in METRICS:
        header += [f"{k} LLM", f"{k} LLM + author"]
    md.append(table(header, [[m] + [x for k in METRICS for x in (fmt(avg["llm"][m][k]), fmt(avg["mix"][m][k]))] for m in NAMES]))

    md += ["", "### Order of the methods", ""]
    order_rows, order_changed = [], []
    for k in METRICS:
        a, b = order(avg["llm"], k), order(avg["mix"], k)
        order_rows.append([k, a, b, "yes" if a == b else "**no**"])
        if a != b:
            order_changed.append(k)
    md.append(table(["Metric", "LLM", "LLM + author", "Same order"], order_rows))

    md += ["", "### Difference to v1", "",
           "Mean over vacancies of (method − v1) with the 95% paired bootstrap interval.", ""]
    rows, sign_changed, ci_changed = [], [], []
    n_excl = {"llm": 0, "mix": 0}
    for m in NAMES:
        if m == BASELINE:
            continue
        for k in METRICS:
            cells = []
            for s in ("llm", "mix"):
                d, lo, hi, _, _ = boot[s][(m, k)]
                cells.append(f"{fmt_signed(d)} [{fmt_signed(lo)}; {fmt_signed(hi)}]")
                n_excl[s] += excludes_zero(lo, hi)
            d1, lo1, hi1, _, _ = boot["llm"][(m, k)]
            d2, lo2, hi2, _, _ = boot["mix"][(m, k)]
            same_sign = sign(d1) == sign(d2)
            same_ci = excludes_zero(lo1, hi1) == excludes_zero(lo2, hi2)
            if not same_sign:
                sign_changed.append(f"{m} {k}")
            if not same_ci:
                ci_changed.append(f"{m} {k} ({'excludes' if excludes_zero(lo1, hi1) else 'includes'} 0 with LLM labels, "
                                  f"{'excludes' if excludes_zero(lo2, hi2) else 'includes'} 0 with LLM + author)")
            rows.append([m, k] + cells + ["yes" if same_sign else "**no**",
                                          "yes" if excludes_zero(lo1, hi1) else "no", "yes" if excludes_zero(lo2, hi2) else "no"])
    md.append(table(["Method", "Metric", "Δ LLM [95% CI]", "Δ LLM + author [95% CI]", "Same sign",
                     "CI excludes 0, LLM", "CI excludes 0, LLM + author"], rows))
    n_cmp = (len(NAMES) - 1) * len(METRICS)

    md += ["", "### Conclusion", ""]
    md.append("- **Order of the methods:** " + ("the same for all five metrics." if not order_changed
                                                 else "changes for " + ", ".join(order_changed) + "."))
    md.append(f"- **Sign of the difference to v1:** " + (f"the same in all {n_cmp} method × metric pairs." if not sign_changed
                                                       else "changes for " + ", ".join(sign_changed) + "."))
    md.append(f"- **95% interval excludes 0:** {n_excl['llm']} of {n_cmp} differences with the LLM labels, "
              f"{n_excl['mix']} of {n_cmp} with the author's labels added"
              + ("; no difference moves across zero." if not ci_changed else "; changes: " + "; ".join(ci_changed) + "."))
    md.append(f"- The check covers 80 of 502 labels. The other {len(llm) - len(ids)} labels stay LLM labels, so this analysis shows "
              "how sensitive the results are to the disagreements found in the sample, not what the results would be with "
              "a full human labeling.")
    OUT_FILE.write_text("\n".join(md) + "\n", encoding="utf-8")

    # --- console summary
    print(f"human check: {len(ids)} pairs ({len(strata['doubt'])} doubtful, {len(strata['other'])} other), "
          f"{len(changed)} labels differ -> results/human_check.md")
    for name, _ in groups:
        a = agree[name]
        lo, hi, _ = a["ci"]
        print(f"{name:18s} exact {a['exact']:.3f} within1 {a['within1']:.3f} QWK {a['qwk']:.3f} [{lo:.3f}; {hi:.3f}] "
              f"binary {a['binary']:.3f} kappa {a['binary_kappa']:.3f}")
    print(f"pool estimate      exact {pool_est['exact']:.3f} within1 {pool_est['within1']:.3f} QWK {pool_est['qwk']:.3f} "
          f"binary {pool_est['binary']:.3f}")
    print("order changed:", order_changed or "none", "| sign changed:", sign_changed or "none", "| CI changed:", ci_changed or "none")


if __name__ == "__main__":
    main()
