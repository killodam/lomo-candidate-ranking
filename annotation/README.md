# Annotation

This folder holds the relevance labels that the coursework uses to compare the ranking methods. The pool has 502 (vacancy, profile) pairs from 30 vacancies. An LLM (Claude Opus 5.5, six blind copies of the model) scored every pair on a 0–3 scale. The author then checked 80 of these pairs blind. The full protocol of the LLM labeling and of the human check is in [`LLM_PROTOCOL.md`](LLM_PROTOCOL.md).

## Files

**Generated** by [`prep/build_pool.js`](../prep/build_pool.js) (`npm run build:pool`). Do not edit these files by hand.

| File | Contents |
|---|---|
| `pool.csv` | One row per pair, 502 rows, grouped by vacancy, in random order. Columns: `pair_id` (random id, `a0001`–`a0502`), `vacancy_id` (`v01`–`v30`), `vacancy_title`, `vacancy_text`, `profile_id` (`p001`–`p360`), `profile_text` (the profile as the annotator reads it: title, grade, skills, jobs with years, education, "about me"), `score` (empty). This is what the LLM annotators read. |
| `pool_key.csv` | How each pair got into the pool. **Not shown to annotators.** Columns: `pair_id`, `vacancy_id`, `profile_id`, `sources`, `rank_backend_deterministic_v1`, `rank_bm25`, `rank_e5`. `sources` lists, joined by `\|`, the methods whose top 10 for this vacancy contain the profile (`backend_deterministic_v1`, `bm25`, `e5`). It is `intent` if no method put the profile in its top 10 and the profile was added because of its generation intent (it was generated as a "strong", "near" or "paraphrase" match for this vacancy). The `rank_*` columns give the position of the profile (1 = top) in each method's full ranking of all 360 profiles. |
| `sheet_main.csv` | All 502 pairs, in the order of `pool.csv`, for import into Google Sheets by a human annotator. Columns: `pair_id`, `vacancy`, `profile`, `score` (empty). The `vacancy` cell has the full vacancy text only in the first row of each vacancy. The next rows of the same vacancy have only `vNN: title`. |
| `sheet_second.csv` | The same format, for a second annotator: the 109 pairs of six vacancies (3 IT, 3 finance: v05, v09, v18, v21, v22, v26), drawn with a fixed seed. The LLM relabeling (rerun) used this file. |

The pool for each vacancy is the union of the top 10 of three methods (the baseline v1 `backend_deterministic_v1`, BM25 and e5), plus every "strong", "near" and "paraphrase" profile of that vacancy that the union does not contain yet. TF-IDF was not used to build the pool. In the evaluation, a profile outside the pool counts as not relevant.

**Inputs**. No script in the repository writes these files.

| File | Contents |
|---|---|
| `INSTRUCTION.md` | The instruction for annotators (Russian). The LLM annotators and the author used it. |
| `llm_labels.csv` | The LLM scores for all 502 pairs, in the order of `pool.csv`. Columns: `pair_id`, `llm_score` (0–3), `rationale` (one short Russian phrase). A rationale that starts with «сомнение:» ("doubt") means that the LLM hesitated between two neighbouring scores. These are the relevance labels that `analysis/evaluate.py` uses. |
| `llm_labels_rerun.csv` | A second LLM labeling (rerun) of the 109 pairs of `sheet_second.csv` by two new copies of the model, in the order of `sheet_second.csv`. Same columns as `llm_labels.csv`. It measures the repeatability of the model ([`LLM_PROTOCOL.md`, section 9](LLM_PROTOCOL.md#9-reliability)). |
| `llm_requirements.md` | The notes of the LLM annotators: the must-have and "nice to have" requirements of each vacancy, written down before scoring, without edits (Russian). |
| `control.csv` | A blind control for the author: all 56 pairs of vacancies v05, v21 and v26 in the `sheet_main.csv` format (`pair_id`, `vacancy`, `profile`, `score`), without LLM scores or rationales. The `score` column is empty: the control is not labeled yet. |
| `human_check.csv` | The author's blind scores for 80 pairs. Columns: `pair_id`, `human_score` (0–3). See [Human check](#human-check). |
| `LLM_PROTOCOL.md` | The protocol of the LLM labeling, of the rerun and of the human check. |

The vacancy and profile texts contain line breaks inside cells. Read the CSV files with a CSV parser, not line by line. The files that `prep/build_pool.js` writes and the LLM label files are UTF-8 with BOM, so that Excel and Google Sheets show Cyrillic correctly.

## Language

The vacancy and profile texts, the LLM rationales, `INSTRUCTION.md` and `llm_requirements.md` are in Russian. `INSTRUCTION.md` and `llm_requirements.md` stay in Russian on purpose: they are the materials that the annotators actually used and wrote. `INSTRUCTION.md` still names the sheet columns in Russian (`Вакансия`, `Профиль`, `Оценка`). In the current sheet files these columns are `vacancy`, `profile` and `score`.

### The scale

An English summary of the scale in `INSTRUCTION.md`:

| Score | Meaning |
|---|---|
| 3 | would invite to an interview right away |
| 2 | would rather invite |
| 1 | would consider if there are no better candidates |
| 0 | would not consider |

A pair is **relevant** if its score is 2 or 3.

The other key rules of `INSTRUCTION.md`:

- Score only from the text of the vacancy and the profile. Do not open other files of the project.
- Compare the candidate's experience and skills with the duties and the must-have requirements of the vacancy.
- Grade, work format (office, remote, hybrid) and salary do not affect the score, even if they do not match the vacancy.
- Synonyms count. A skill can have another name: another word, an abbreviation ("k8s" for "Kubernetes", "Postgres" for "PostgreSQL"), another language, or a description of tasks the candidate did.
- "Nice to have" requirements are optional. If the candidate does not meet them, do not lower the score.
- Put an integer from 0 to 3 in the score column. Do not change the other columns.

The LLM annotators also received a working interpretation of the scale in addition to `INSTRUCTION.md`. [`LLM_PROTOCOL.md`, section 3](LLM_PROTOCOL.md#3-instruction) quotes it with an English translation.

## Human check

The author scored 80 pairs blind: the author did not see the LLM scores or rationales while scoring. The scale and the instruction were the same as for the LLM (`INSTRUCTION.md`). The scores are in `human_check.csv`.

The sample has two strata:

- 50 random pairs out of the 118 pairs whose LLM rationale contains «сомнение» ("doubt"), taken in turn from each vacancy. Their LLM scores: 3 pairs with 0, 13 with 1, 21 with 2, 13 with 3.
- 30 random pairs out of the other 384 pairs, about evenly across the LLM scores: 8 pairs with 0, 7 with 1, 7 with 2, 8 with 3.

The selection code is [`analysis/select_human_check.js`](../analysis/select_human_check.js): a linear congruential generator with seed 20261204 over the pairs in the row order of `sheet_main.csv`. `reproduce.sh` checks that it selects exactly the pairs of `human_check.csv`, in the same order, and [`analysis/human_check.py`](../analysis/human_check.py) checks the composition.

The sample over-represents doubtful pairs and evens out the LLM scores. So the agreement on these 80 pairs is not an estimate for the whole pool unless the pairs are reweighted. [`results/human_check.md`](../results/human_check.md) reports the agreement for all 80 pairs and for each stratum separately, and a sensitivity analysis in which the author's scores replace the LLM scores for these 80 pairs. The details are in [`LLM_PROTOCOL.md`, section 10](LLM_PROTOCOL.md#10-human-check).
