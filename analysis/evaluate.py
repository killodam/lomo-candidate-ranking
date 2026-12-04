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
"""

import csv
import json
import re
import subprocess
from collections import defaultdict
from pathlib import Path

import numpy as np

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
BASELINE = "v1"
POOL_METHODS = ("v1", "bm25", "e5")
E5_MODEL = "intfloat/multilingual-e5-base"  # same model and revision as methods/run_methods.py
E5_REVISION = "d128750597153bb5987e10b1c3493a34e5a4502a"
METRICS = ["nDCG@5", "nDCG@10", "Recall@5", "MAP", "MRR"]
TYPE_RU = {"strong": "сильный", "near": "близкий", "adjacent": "смежный", "paraphrase": "пересказ",
           "lexical_trap": "ловушка", "background": "фоновый"}


# ---------------------------------------------------------------- data

def ru_list(items):
    """'a', 'a и b', 'a, b и c'."""
    items = list(items)
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " и " + items[-1]


def read_jsonl(path):
    with open(path, encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def read_csv(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def load():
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


def quadratic_kappa(a, b, k=4):
    """Cohen's kappa with quadratic weights for grades 0..k-1."""
    o = np.zeros((k, k))
    for x, y in zip(a, b):
        o[x, y] += 1
    w = np.array([[(i - j) ** 2 / (k - 1) ** 2 for j in range(k)] for i in range(k)])
    e = np.outer(o.sum(1), o.sum(0)) / o.sum()
    return float(1 - (w * o).sum() / (w * e).sum())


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

def fmt(x, digits=3):
    return f"{x:.{digits}f}".replace(".", ",")


def fmt_signed(x):
    """Signed, with a 4th decimal when 3 decimals would round to zero."""
    digits = 4 if abs(x) < 0.0005 else 3
    return ("+" if x >= 0 else "−") + fmt(abs(x), digits)


def table(header, rows):
    lines = ["| " + " | ".join(header) + " |", "|" + "|".join("---" for _ in header) + "|"]
    lines += ["| " + " | ".join(str(c) for c in r) + " |" for r in rows]
    return "\n".join(lines)


def tokens_text(expl, n=6):
    toks = [t for t in expl["tokens"] if t["share"] >= 0.005][:n]
    return ", ".join(f"{t['display']} {round(100 * t['share'])}%" for t in toks) or "общих токенов нет"


def cell(text):
    return str(text).replace("|", "/").replace("\n", " ")


# ---------------------------------------------------------------- main

def main():
    vacancies, grade, why, readable, runs = load()
    vids = [v["id"] for v in vacancies]
    vac = {v["id"]: v for v in vacancies}
    domain = {v["id"]: v["domain"] for v in vacancies}
    per = {m: {v: metrics_for(runs[m][v], grade[v]) for v in vids} for m, _ in METHODS}
    names = [m for m, _ in METHODS]
    OUT.mkdir(exist_ok=True)

    # --- results/metrics.csv: method x vacancy x metric
    with open(OUT / "metrics.csv", "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["method", "run_file", "vacancy_id", "domain", "metric", "value"])
        for m, name in METHODS:
            for v in vids:
                for metric in METRICS + [f"judged@{k}" for k in KS]:
                    w.writerow([m, name, v, domain[v], metric, f"{per[m][v][metric]:.6f}"])

    groups = {"все 30": vids, "IT (v01–v20)": [v for v in vids if domain[v] == "it"],
              "финансы (v21–v30)": [v for v in vids if domain[v] == "finance"]}
    avg = {g: {m: {k: mean([per[m][v][k] for v in vs]) for k in METRICS + ["judged@5", "judged@10"]} for m in names}
           for g, vs in groups.items()}

    # --- paired bootstrap of the difference to v1
    rng = np.random.default_rng(SEED)
    idx = rng.integers(0, len(vids), size=(N_BOOT, len(vids)))
    boot = {}
    for m in names:
        if m == BASELINE:
            continue
        for k in ("nDCG@5", "Recall@5"):
            d = np.array([per[m][v][k] - per[BASELINE][v][k] for v in vids])
            means = d[idx].mean(axis=1)
            lo, hi = np.percentile(means, [2.5, 97.5])
            boot[(m, k)] = (float(d.mean()), float(lo), float(hi), int(np.sum(d > 0)), int(np.sum(d < 0)))

    # --- results/metrics.md
    method_list = ", ".join(m + (f" (`{name}`, бейзлайн)" if m == BASELINE else (f" (`{name}`)" if name != m else ""))
                            for m, name in METHODS)
    outside = [m for m in names if m not in POOL_METHODS]
    best_recall = mean([min(5, per[BASELINE][v]["relevant"]) / per[BASELINE][v]["relevant"] for v in vids])
    md = ["# Первые результаты сравнения методов ранжирования", "",
          "Сгенерировано `analysis/evaluate.py` (сид " + str(SEED) + ", " + f"{N_BOOT:,}".replace(",", " ")
          + " повторов бутстрапа). Числа вручную не правились.", "",
          "**Оценки релевантности — предразметка LLM** (`annotation/llm_labels.csv`, протокол `annotation/LLM_PROTOCOL.md`). "
          "Человеком они пока не проверены, поэтому результаты предварительные.", "",
          "## Как считалось", "",
          f"- 30 вакансий, 360 профилей; каждый метод ранжирует все профили. Методы: {method_list} (`docs/METHODS.md`).",
          f"- Профиль без оценки считается нерелевантным (оценка 0). Пул для разметки строился из топ-10 методов {ru_list(POOL_METHODS)} "
          "и профилей, задуманных сильными, близкими и пересказами"
          + (f"; у {ru_list(outside)} в топе встречаются неразмеченные профили, и для "
             + ("этого метода" if len(outside) == 1 else "этих методов") + " метрики могут быть занижены." if outside else "."),
          "- nDCG@k: градуированная релевантность 0–3, выигрыш 2^оценка − 1, дисконт log2(место + 1); идеальный порядок — по всем оценкам вакансии.",
          "- Recall@5, MAP, MRR: релевантен профиль с оценкой 2 или 3. MAP — среднее по вакансиям средней точности по всему ранжированию.",
          f"- У каждой вакансии от {min(per[BASELINE][v]['relevant'] for v in vids)} до {max(per[BASELINE][v]['relevant'] for v in vids)} "
          f"релевантных профилей, поэтому Recall@5 не может достичь 1: максимум в среднем по 30 вакансиям — {fmt(best_recall)}.",
          "- Разница с v1 — среднее по вакансиям (метод − v1); 95% доверительный интервал — парный бутстрап по вакансиям, перцентильный.", ""]

    md += ["## Сводная таблица: среднее по 30 вакансиям", ""]
    md.append(table(["Метод"] + METRICS, [[m] + [fmt(avg["все 30"][m][k]) for k in METRICS] for m in names]))
    md += ["", "## Разница с бейзлайном v1", ""]
    rows = []
    for m in names:
        if m == BASELINE:
            continue
        r = []
        for k in ("nDCG@5", "Recall@5"):
            d, lo, hi, up, down = boot[(m, k)]
            r += [fmt_signed(d), f"[{fmt_signed(lo)}; {fmt_signed(hi)}]", f"{up} / {down}"]
        rows.append([m] + r)
    md.append(table(["Метод", "Δ nDCG@5", "95% ДИ", "лучше / хуже v1, вакансий", "Δ Recall@5", "95% ДИ", "лучше / хуже v1, вакансий"], rows))
    md += ["", "## Доля размеченных профилей в топе", "",
           "Доля профилей в топ-5 и топ-10 метода, у которых есть оценка, по всем 30 вакансиям. "
           f"Пул строился из {', '.join(POOL_METHODS)}, поэтому у них она равна 1.", ""]
    md.append(table(["Метод", "топ-5", "топ-10"], [[m, fmt(avg["все 30"][m]["judged@5"], 2), fmt(avg["все 30"][m]["judged@10"], 2)] for m in names]))
    for g in ("IT (v01–v20)", "финансы (v21–v30)"):
        md += ["", f"## {g[0].upper() + g[1:]}", ""]
        md.append(table(["Метод"] + METRICS, [[m] + [fmt(avg[g][m][k]) for k in METRICS] for m in names]))
    first = {r["pair_id"]: int(r["llm_score"]) for r in read_csv(ROOT / "annotation/llm_labels.csv")}
    second = {r["pair_id"]: int(r["llm_score"]) for r in read_csv(ROOT / "annotation/llm_labels_rerun.csv")}
    qwk_rerun = quadratic_kappa([first[i] for i in second], [second[i] for i in second])
    meta_all = read_jsonl(ROOT / "data/profiles_meta.jsonl")
    n_par = sum(m["type"] == "paraphrase" for m in meta_all)
    n_trap = sum(m["type"] == "lexical_trap" for m in meta_all)
    n_trunc = json.loads((ROOT / "runs/methods_stats.json").read_text(encoding="utf-8"))["e5"]["vacancies_truncated"]
    md += ["", "## Ограничения", "",
           f"- **Оценки — предразметка LLM**, человеком они не проверены. Повторная разметка {len(second)} пар той же моделью дала "
           f"согласие {fmt(qwk_rerun, 2)} по каппе с квадратичными весами (`annotation/LLM_PROTOCOL.md`, раздел 9). "
           "Это повторяемость модели, а не правильность оценок.",
           f"- **Пул неполный.** Профиль вне пула считается нерелевантным. Пул собран из топ-10 {ru_list(POOL_METHODS)}"
           + (f", поэтому {ru_list(outside)} " + ("может" if len(outside) == 1 else "могут")
              + " терять баллы за неразмеченные профили, которые на деле релевантны." if outside else "."),
           f"- **Профили синтетические.** {n_par + n_trap} из {len(meta_all)} профилей построены как проверка лексического сравнения: "
           f"в {n_par} пересказах обязательные навыки названы иначе, чем в вакансии, а {n_trap} ловушек повторяют лексику вакансии "
           "без ключевой компетенции (`docs/DATA_SCHEMA.md`, раздел 3.1). На реальных резюме доли таких случаев могут быть другими.",
           f"- **{len(vids)} вакансий** — небольшая выборка: доверительные интервалы широкие, и разница между методами без v1 здесь не проверялась.",
           f"- **e5 видит не весь текст** у {n_trunc} вакансий длиннее лимита модели в токенах (`docs/METHODS.md`, раздел 6)."]
    md += ["", "## nDCG@5 по вакансиям", ""]
    md.append(table(["Вакансия", "Релевантных"] + names,
                    [[f"{v} {cell(vac[v]['title'])}", per[BASELINE][v]["relevant"]] + [fmt(per[m][v]["nDCG@5"], 2) for m in names] for v in vids]))
    md += ["", "Полные значения всех метрик по вакансиям — `results/metrics.csv`."]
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
                expl = "токены: " + tokens_text(v1x[(v, pid)])
            else:
                expl = "; ".join(f"«{cell(s)}» ({fmt(c, 2)})" for s, c in e5x.nearest(v, profiles[pid]))
            rows.append([i + 1, pid, cell(profiles[pid]["title"]), "—" if g is None else g,
                         cell(why[v].get(pid, "не размечен")), intent(meta[pid], v), expl])
        return table(["Место", "Профиль", "Должность", "Оценка", "Обоснование LLM", "Замысел", "Почему здесь"], rows)

    ex = ["# Разбор ошибок: e5 против v1", "",
          "Сгенерировано `analysis/evaluate.py`. Оценка и обоснование — из `annotation/llm_labels.csv` (предразметка LLM, человеком не проверена). "
          "«Замысел» — тип профиля из `data/profiles_meta.jsonl`, разметчикам он не показывался. Тип относится к вакансии, "
          "для которой профиль сгенерирован: «сильный для v25» в выдаче другой вакансии значит профиль, задуманный сильным для v25.", "",
          "Как читать колонку «Почему здесь»:", "",
          "- **v1**: общие токены вакансии и профиля после токенизатора и синонимов самого движка; процент — доля токена в косинусной "
          "близости TF-векторов, на которой основан балл v1 (`analysis/v1_explain.js`). Сверху косинус умножается на коэффициент грейда и получает бонусы.",
          "- **e5**: две фразы профиля, которые ближе всего по смыслу к тексту вакансии, и их косинусная близость в той же модели "
          "(`intfloat/multilingual-e5-base`). Метод сравнивает профиль целиком, так что это приближённое объяснение.", ""]
    for title, chosen in (("e5 заметно лучше v1 по nDCG@5", better), ("e5 хуже v1 по nDCG@5", worse)):
        ex += [f"## {title}", ""]
        if len(chosen) < 2:
            ex += [f"Таких вакансий меньше двух: {len(chosen)}.", ""]
        for v in chosen:
            ex += [f"### {v}: {vac[v]['title']}", "",
                   f"nDCG@5: v1 {fmt(per[BASELINE][v]['nDCG@5'])}, e5 {fmt(per['e5'][v]['nDCG@5'])} "
                   f"(разница {'+' if diff[v] >= 0 else ''}{fmt(diff[v])}). Релевантных профилей (оценка 2–3): {per[BASELINE][v]['relevant']}.", "",
                   "**Топ-5 v1**", "", top5_table(v, BASELINE), "", "**Топ-5 e5**", "", top5_table(v, "e5"), ""]

    ex += ["## Пример для защиты: пересказ против лексической ловушки", ""]
    if not cands:
        ex += ["Нет вакансии, где размеченный пересказ (оценка 2–3) стоит в v1 ниже размеченной ловушки (оценка 0–1).", ""]
    else:
        _, _, v, a, b = cands[0]
        ex += [f"Выбрано скриптом: из {len(cands)} вакансий, где пересказ получил оценку 2–3, ловушка — 0–1, а v1 ставит ловушку выше, "
               "взята та, где больше разница оценок, затем — разница мест в v1.", "",
               f"### {v}: {vac[v]['title']}", "", "Текст вакансии (как его получают методы):", "",
               "> " + vac[v]["text"].replace("\n", "\n> "), "",
               "**Места в выдаче методов** (из 360):", ""]
        ex.append(table(["Профиль", "Замысел", "Оценка LLM"] + names,
                        [[pid, intent(meta[pid], v), grade[v][pid]] + [rank_of[m][v][pid] for m in names] for pid in (a, b)]))
        for pid, label in ((a, "Сильный кандидат, навыки названы иначе"), (b, "Лексическая ловушка")):
            mt = meta[pid]
            ex += ["", f"#### {pid}: {label}", "",
                   f"Оценка LLM: **{grade[v][pid]}** — «{why[v][pid]}».", "", "```", readable[v][pid], "```", "",
                   f"- v1: косинус {fmt(v1x[(v, pid)]['cosine'])}, токены: {tokens_text(v1x[(v, pid)], 10)}.",
                   "- e5, ближе всего по смыслу: " + "; ".join(f"«{s}» ({fmt(c, 2)})" for s, c in e5x.nearest(v, profiles[pid], 3)) + "."]
            if mt["type"] == "paraphrase":
                ex.append("- Как в профиле названы обязательные навыки вакансии: " + "; ".join(
                    f"{skill} → {'«' + x['text'] + '»' if x['as'] == 'alt' else 'задача «' + x['text'] + '»'}" for skill, x in mt["paraphrased"].items()) + ".")
            else:
                ex.append("- Чего нет в профиле (ключевые навыки роли): " + ", ".join(mt["lacks"]) + ".")
        ra, rb = rank_of[BASELINE][v][a], rank_of[BASELINE][v][b]
        right = [m for m in names if rank_of[m][v][a] < rank_of[m][v][b]]
        ex += ["", "**Вывод.** "
               f"v1 ставит ловушку на {rb}-е место, а сильного кандидата — на {ra}-е. Основа балла v1 — косинус TF-векторов вакансии и профиля: "
               f"у ловушки он {fmt(v1x[(v, b)]['cosine'])}, у сильного кандидата {fmt(v1x[(v, a)]['cosine'])}. Ловушка повторяет слова вакансии, "
               "а сильный кандидат называет обязательные навыки другими словами, поэтому среди его общих с вакансией токенов нет их названий. "
               f"e5 тоже ставит ловушку выше: на {rank_of['e5'][v][b]}-е место, сильного кандидата — на {rank_of['e5'][v][a]}-е. "
               + (f"Сильного кандидата выше ловушки ставят: {', '.join(right)}. " if right else "Сильного кандидата выше ловушки не ставит ни один из методов. ")
               + "Разметчик оценил кандидата, который закрывает обязательные требования другими словами, выше кандидата, "
               "который повторяет лексику вакансии без ключевой компетенции. Метод ранжирования должен ставить первого раньше.", ""]
        if rank_of["e5"][v][a] < rank_of["e5"][v][b]:
            raise SystemExit("defence example: e5 orders this pair correctly; the conclusion text above assumes it does not")
    (OUT / "examples.md").write_text("\n".join(ex) + "\n", encoding="utf-8")

    # --- console summary
    print(f"metrics for {len(names)} methods x {len(vids)} vacancies -> results/metrics.csv, metrics.md, examples.md")
    for m in names:
        a = avg["все 30"][m]
        print(f"{m:6s} " + "  ".join(f"{k} {a[k]:.3f}" for k in METRICS) + f"  judged@5 {a['judged@5']:.2f} judged@10 {a['judged@10']:.2f}")
    for (m, k), (d, lo, hi, up, down) in boot.items():
        print(f"{m:6s} Δ{k} {d:+.3f} [{lo:+.3f}; {hi:+.3f}]  better/worse {up}/{down}")
    print("e5 better:", [(v, round(diff[v], 3)) for v in better], "worse:", [(v, round(diff[v], 3)) for v in worse])
    print("defence candidates:", [(c[2], c[3], c[4], c[0], c[1]) for c in cands])


def intent(m, v):
    """Generation intent of a profile relative to vacancy v."""
    if m["target_vacancy"] == v:
        return TYPE_RU[m["type"]]
    if m["target_vacancy"] is None:
        return "фоновый"
    return f"{TYPE_RU[m['type']]} для {m['target_vacancy']}"


if __name__ == "__main__":
    main()
