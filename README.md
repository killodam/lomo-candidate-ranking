# Comparing methods for ranking candidates against vacancies

Coursework materials: code, data, labels and results.

## Goal

Compare how well different methods order candidates for a vacancy text. The baseline is v1, a deterministic ranking function based on token overlap. Three methods are compared with it:

- **tfidf** — TF-IDF and cosine similarity;
- **bm25** — BM25 with stemming;
- **e5** — dense embeddings from the model `intfloat/multilingual-e5-base`.

Each method ranks 360 synthetic profiles for each of 30 real vacancies from hh.ru. Quality is measured on relevance scores 0–3 with nDCG@5, nDCG@10, Recall@5, MAP and MRR. For the difference from v1, a 95% confidence interval is computed with a paired bootstrap over vacancies.

**Language.** The data are in Russian: vacancy texts, profile texts and LLM rationales. Two experiment materials also stay in Russian: the annotation instruction `annotation/INSTRUCTION.md` and the annotators' notes `annotation/llm_requirements.md`. `annotation/README.md` gives an English overview of the annotation folder.

**About the v1 baseline.** v1 is the candidate-ranking function `backend-deterministic-v1` from the product LOMO: an employer enters a vacancy text, and the function orders candidate profiles. The repository contains only this file, unchanged: `engines/backend_deterministic_v1.js`. Its origin and checksum are in `engines/SOURCES.md`. The rest of the product code is not part of this work. `docs/METHODS.md`, section 2, describes how v1 works.

## Results

Summary: `results/metrics.md`. Values per vacancy: `results/metrics.csv`. Error analysis: `results/examples.md`. Mean over 30 vacancies:

| Method | nDCG@5 | Recall@5 | MAP | MRR | nDCG@5 difference from v1, 95% CI |
|---|---|---|---|---|---|
| v1 | 0.687 | 0.433 | 0.667 | 0.799 | — |
| tfidf | 0.797 | 0.538 | 0.857 | 0.917 | +0.110 [+0.019; +0.211] |
| bm25 | 0.774 | 0.522 | 0.846 | 0.883 | +0.088 [−0.017; +0.203] |
| e5 | 0.783 | 0.508 | 0.828 | 0.942 | +0.096 [+0.012; +0.186] |

The relevance scores are LLM labels. The author checked 80 of them blind: see the section "Labeling" and `results/human_check.md`.

**RQ3: the tokenizer and the dictionaries of v1.** Four variants of v1 on the same data, pool and labels (`results/rq3_tokenizer.md`, `docs/METHODS.md`, section 8): v1 with a fixed tokenizer (`v1-fixtok`: C#, F#, .NET and «.js» names are kept, «1С» in Cyrillic becomes `1c`, hyphenated words are split), and v1 without the synonym dictionary, without the dictionary of implied skills, and without both. Mean over 30 vacancies:

| Variant | nDCG@5 | Recall@5 | nDCG@5 difference from v1, 95% CI |
|---|---|---|---|
| v1 | 0.687 | 0.433 | — |
| v1-fixtok | 0.706 | 0.433 | +0.019 [−0.019; +0.060] |
| v1 without synonyms | 0.658 | 0.442 | −0.028 [−0.075; +0.015] |
| v1 without implied skills | 0.701 | 0.444 | +0.014 [−0.010; +0.041] |
| v1 without both | 0.701 | 0.460 | +0.014 [−0.043; +0.073] |

All intervals include zero, over the 30 vacancies and also over the 20 IT and the 10 finance vacancies alone. On the IT vacancies, the fixed tokenizer gives +0.041 [−0.008; +0.094]. Its «1С» rule makes it worse on v20 «Программист 1С» (0.709 → 0.578): the vacancy now also counts as a finance vacancy, and a lexical trap with finance words gets a domain bonus and enters the top-5. The error analysis of v1 (`results/v1_errors.md`) finds 37 false positives in the top-5 and 33 strong profiles below rank 20. 29 of the 37 false positives come from lexical traps or the dictionaries. 20 of the 33 missed profiles name the required skills in other words, and the dictionaries do not connect these words. The best variant, v1-fixtok (nDCG@5 0.706), stays below tfidf (0.797), bm25 (0.774) and e5 (0.783).

## Structure

| Folder or file | Contents |
|---|---|
| `reproduce.sh` | one script that rebuilds all derived files in order and compares them with the repository version |
| `requirements.txt` | Python dependencies with pinned versions |
| `package.json` | Node commands for individual steps; no external packages |
| `engines/` | the v1 baseline, unchanged, and its origin (`SOURCES.md`); `backend_deterministic_v1_fixtok.js` — v1 with the fixed tokenizer, for RQ3 |
| `harness/` | harness: runs v1 and its RQ3 variants on the shared data and builds a full ranking (`docs/HARNESS.md`) |
| `methods/` | Python methods tfidf, bm25, e5 (`docs/METHODS.md`) |
| `prep/` | building the vacancies from the source file, the generator of synthetic profiles, building the pool of pairs for labeling |
| `data/` | `raw_manual/` — source vacancies from hh.ru; `vacancies.jsonl`, `profiles.jsonl` and their metadata (`docs/DATA_SCHEMA.md`); `fixtures/` — smoke-test data |
| `annotation/` | `README.md` — English overview of the folder; pool of pairs `pool.csv`; instruction `INSTRUCTION.md` (in Russian); LLM labels `llm_labels.csv`; protocol `LLM_PROTOCOL.md`; repeat labeling `llm_labels_rerun.csv`; blind control set `control.csv`; annotators' notes `llm_requirements.md` (in Russian); `human_check.csv` — the author's blind check of 80 pairs (`pair_id`, `human_score`); files for Google Sheets `sheet_main.csv` and `sheet_second.csv` (columns `pair_id`, `vacancy`, `profile`, `score`); `pool_key.csv` — how each pair got into the pool (not shown to annotators) |
| `analysis/` | `evaluate.py` — metrics and bootstrap; `select_human_check.js` — selection of the 80 pairs for the author's check; `human_check.py` — agreement between the author and the LLM, sensitivity analysis; `rq3_tokenizer.py` — metrics of the RQ3 variants of v1; `v1_errors.py` — error analysis of v1, with `v1_diagnostics.js` (token details and the check "v1 with IDF"); `v1_explain.js` — contribution of each token to the v1 score |
| `results/` | `metrics.csv` (method × vacancy × metric), `metrics.md` (summary, intervals, IT/finance breakdown, limitations), `examples.md` (error analysis of e5 and v1, an example for the defense), `human_check.md` (report of `analysis/human_check.py`), `rq3_tokenizer.md` and `rq3_tokenizer.csv` (RQ3 variants of v1), `v1_errors.md` (error analysis of v1) |
| `runs/` | method outputs `runs/<method>.jsonl`, including the RQ3 variants `runs/backend_deterministic_v1_{fixtok,nosyn,noimpl,nodict}.jsonl`; `sanity_ranks.md` — sanity check against the generation intent; `methods_stats.json` — running time; `smoke/` — smoke test |
| `docs/` | `METHODS.md` — methods, including a description of v1; `DATA_SCHEMA.md` — data format; `HARNESS.md` — how the harness works |

## How to reproduce

You need Node ≥ 18 and Python 3.10–3.12. Tested on macOS (Apple M3): Node 24.14.1, Python 3.10.11. No npm packages are needed: the Node code uses only built-in modules. The first run needs internet access: the script installs Python packages (about 750 MB on disk, including torch) and downloads the e5 model from Hugging Face (1.1 GB, into `~/.cache/huggingface`).

```bash
git clone <repository URL> && cd <folder>
bash reproduce.sh                      # if python3 is another version: PYTHON=python3.10 bash reproduce.sh
```

What `reproduce.sh` does:

0. Saves copies of all derived files from the repository to a temporary folder, to compare with them later.
1. Creates the environment `.venv` and installs the dependencies from `requirements.txt`.
2. Deletes the derived files.
3. Builds the vacancies: `data/raw_manual/vacancies.txt` → `data/vacancies.jsonl`.
4. Generates 360 profiles: `data/profiles.jsonl`.
5. Runs the harness self-test, the smoke test, v1 → `runs/backend_deterministic_v1.jsonl`, and the four RQ3 variants of v1 → `runs/backend_deterministic_v1_fixtok.jsonl`, `_nosyn`, `_noimpl`, `_nodict`.
6. Runs tfidf, bm25 and e5 → `runs/tfidf.jsonl`, `runs/bm25.jsonl`, `runs/e5.jsonl`.
7. Builds the pool of pairs for labeling and immediately compares `annotation/pool.csv` with the repository version. The LLM labels are tied to the `pair_id` values of this pool, so the script stops if the two files differ.
8. Writes the sanity check `runs/sanity_ranks.md`.
9. Computes the metrics on the LLM labels → `results/metrics.csv`, `results/metrics.md`, `results/examples.md`.
10. Selects the human-check sample again with `analysis/select_human_check.js` and checks that it gives exactly the pairs of `annotation/human_check.csv`, in the same order. The script stops if they differ.
11. Runs the human-check analysis `analysis/human_check.py` → `results/human_check.md`.
12. Computes the metrics of the RQ3 variants → `results/rq3_tokenizer.csv`, `results/rq3_tokenizer.md`.
13. Runs the error analysis of v1 → `results/v1_errors.md`.
14. Compares the 25 rebuilt files byte for byte with the saved copies and prints "matches" or "DIFFERS" for each file.

Exit code 0 means that all files matched. The running time (`runs/methods_stats.json`) is rebuilt but not compared: it changes from run to run.

Inputs that the script does not rebuild: the source vacancies `data/raw_manual/`, the generator code and dictionaries in `prep/`, the two engine files in `engines/`, the LLM labels `annotation/llm_labels.csv` and `annotation/llm_labels_rerun.csv`, and the author's scores `annotation/human_check.csv`. The LLM labels are not recomputed: a new request to the model would give a different rationale text.

You can run individual steps with the commands from `package.json`, for example `npm run selftest`, `npm run smoke`, `npm run evaluate`.

All random choices use fixed seeds. In the repository code, the seed is at the top of the file:

| What | File | Seed |
|---|---|---|
| profiles | `prep/generate_profiles.js` | 20261119 |
| pool and order of pairs for labeling | `prep/build_pool.js` | 20261119 |
| bootstrap | `analysis/evaluate.py`, `analysis/human_check.py`, `analysis/rq3_tokenizer.py` | 20261204 |
| human-check sample | `analysis/select_human_check.js` | 20261204 |

## Data

**Vacancies.** 30 vacancies from hh.ru: 20 IT vacancies (v01–v20) and 10 finance vacancies (v21–v30). The texts were copied by hand from the vacancy pages in November 2026: v21 on 2026-11-10 (`data/raw_manual/vacancies_old.txt`), the others by 2026-11-19 (`data/raw_manual/vacancies.txt`). The link to the vacancy page is in the field `source_url`. The employer and the grade are in `data/vacancies_meta.jsonl`. The texts were not paraphrased. The script `prep/build_vacancies.js` keeps whole lines or fragments that end at a sentence boundary, by the rules in `prep/vacancy_cleaning.js`. It also checks that each fragment occurs word for word in the source (`docs/DATA_SCHEMA.md`, section 2.1).

**Candidate profiles.** 360 synthetic profiles. `prep/generate_profiles.js` generates them with seed 20261119. With the same seed, the files are identical byte for byte. The profiles describe no real people; the names are invented. For each vacancy, the generator made profiles of different types: strong, near, adjacent, paraphrase (a strong candidate names the required skills in other words) and lexical trap (many words in common with the vacancy, but no key competence). There are also 90 background profiles. The profile type is recorded in `data/profiles_meta.jsonl`. The methods and the annotators do not get it. Details: `docs/DATA_SCHEMA.md`, section 3.

**Labeling pool.** Not all 30 × 360 pairs were scored, only 502 pairs. For each vacancy, the pool is the union of the top 10 of v1, bm25 and e5, plus the profiles generated as strong, near and paraphrase if they are not already there (`prep/build_pool.js`). When the metrics are computed, a profile outside the pool counts as not relevant.

## Labeling

Each pair got a score on a 0–3 scale by the instruction `annotation/INSTRUCTION.md`: 3 — "would invite to an interview right away", 2 — "would rather invite", 1 — "would consider if there are no better candidates", 0 — "would not consider". For Recall@5, MAP and MRR, a pair is relevant if its score is 2 or 3.

An LLM gave the scores: Claude Opus 5.5 (`claude-opus-5-5`), 2026-11-23. To keep the labeling blind, six separate instances of the model with a fresh context gave the scores, 5 vacancies each. They were allowed to read only the instruction and `annotation/pool.csv`. They did not see the profile types, the methods or the ranks. The result is `annotation/llm_labels.csv`: a score and a short rationale for each pair.

The full protocol is in `annotation/LLM_PROTOCOL.md`: the model, the restrictions for the annotators, the work order, the score distribution, and what a human should check first. Its section 9 ("Reliability") reports a repeat labeling of 109 pairs by the same model. It agreed with the first labeling with kappa 0.98 (quadratic weights). This shows that the model is repeatable, not that its scores are correct.

The author checked 80 pairs blind, without seeing the LLM labels: 50 random pairs out of the 118 pairs that the LLM marked as doubtful (the rationale starts with «сомнение:», "doubt:"), taken in turn from each vacancy, and 30 random pairs out of the other 384, 8, 7, 7 and 8 with LLM score 0, 1, 2 and 3. The selection code is `analysis/select_human_check.js` (a linear congruential generator, seed 20261204). The scores are in `annotation/human_check.csv`. The procedure is in `annotation/README.md`. The agreement and a sensitivity analysis (all metrics recomputed with the author's scores in place of the LLM scores for these 80 pairs) are in `results/human_check.md`.

Main numbers from `results/human_check.md`:

- The author and the LLM gave the same score in 49 of 80 pairs (0.613) and differed by more than 1 point in only 1 pair. Quadratic weighted kappa: 0.786 [0.681; 0.858] on all 80 pairs, 0.633 [0.454; 0.765] on the 50 doubtful pairs, 0.888 [0.795; 0.945] on the 30 other pairs.
- On binary relevance (score ≥ 2) they agree in 71 of 80 pairs (κ 0.750). In every disagreement the author called the pair relevant and the LLM did not. Overall, the LLM scores are stricter: the author's score is higher in 26 pairs and lower in 5.
- When the author's scores replace the LLM scores for the 80 pairs, the order of the four methods stays the same for all five metrics. The sign of the difference from v1 stays the same in all 15 method × metric pairs, and the same 12 of 15 confidence intervals exclude zero.
