# LLM pre-labeling protocol

This protocol describes the LLM pre-labeling of relevance for all 502 (vacancy, candidate) pairs in `annotation/pool.csv` on a 0–3 scale. It is the first step of the plan "LLM pre-labeling + human check". The plan was that the author then checks each score and corrects it where needed. In the end, the human check covered 80 pairs, not all 502 (section 10).

## 1. Model and date

- **Model:** Claude Opus 5.5 (`claude-opus-5-5`, Anthropic). Each of the six copies of the model that gave the scores reported this name.
- **Environment:** Claude Code, CLI on macOS.
- **Date:** 2026-11-23.

## 2. Who gave the scores, and why

The synthetic profiles and the pool of pairs were built in the same Claude session that organized the labeling. So this session knows the generation intent: which profiles were designed as strong, which as lexical traps, and so on. If this session had given the scores, the labeling would not be blind.

For this reason, **six separate copies of the model with a fresh context** gave the scores. They did not receive the session history or the generation intent. Each copy had 5 vacancies:

| Annotator | Vacancies | Pairs |
|---|---|---:|
| A | v01–v05 | 86 |
| B | v06–v10 | 81 |
| C | v11–v15 | 89 |
| D | v16–v20 | 82 |
| E | v21–v25 | 84 |
| F | v26–v30 | 80 |

Restrictions for the annotators:

- They were allowed to read only `annotation/INSTRUCTION.md` and `annotation/pool.csv`.
- They were not allowed to open other files and folders of the project (`data/`, `runs/`, `prep/`, `docs/`, `methods/`, `harness/`, `engines/`, `annotation/pool_key.csv` and others), to look at the git history or to search the project.
- `pool.csv` was printed with one command. This command shows the text of a vacancy and all its profiles with their `pair_id`. There were no other scripts for working with the pairs.
- No score came from scripts, heuristics, counts of matching words or embeddings. The annotator gave each score itself after reading the vacancy and the profile.
- Four annotators (A, D, E, F) also ran, on their own initiative, a script that checked the format of their finished file: each pair once, scores 0–3. This script did not affect the scores.
- Five annotators stated explicitly that they opened only these two files. Annotator E wrote that there were no access problems.

The organizing session did not give or change any scores. It checked the annotators' files for completeness and format, merged them into `llm_labels.csv` in the order of `pool.csv`, and computed the distributions.

## 3. Instruction

The annotators worked from `annotation/INSTRUCTION.md`. The scale and the rules below are quoted from it word for word, in Russian. An English translation follows each quote.

| Score | Meaning (original wording) | English translation |
|---|---|---|
| 3 | пригласил бы на собеседование сразу | would invite to an interview right away |
| 2 | скорее пригласил бы | would rather invite |
| 1 | рассмотрел бы, если нет кандидатов лучше | would consider if there are no better candidates |
| 0 | не стал бы рассматривать | would not consider |

1. Сравнивайте опыт и навыки кандидата с обязанностями и обязательными требованиями вакансии.
   *Compare the candidate's experience and skills with the duties and the must-have requirements of the vacancy.*
2. Грейд, формат работы (офис, удалённо, гибрид) и зарплата на оценку не влияют, даже если они не совпадают с вакансией.
   *Grade, work format (office, remote, hybrid) and salary do not affect the score, even if they do not match the vacancy.*
3. Синонимы засчитываются. Навык может быть назван иначе: другим словом, сокращением («k8s» вместо «Kubernetes», «Postgres» вместо «PostgreSQL»), на другом языке или через выполненные задачи.
   *Synonyms count. A skill can have a different name: another word, an abbreviation ("k8s" instead of "Kubernetes", "Postgres" instead of "PostgreSQL"), another language, or a description of tasks the candidate did.*
4. Требования из раздела «будет плюсом» не обязательны. Если их нет, оценку не снижайте.
   *Requirements from the «будет плюсом» ("nice to have") section are optional. If the candidate does not meet them, do not lower the score.*

All six annotators received a common **working interpretation of the scale**, so that they would understand the scale in the same way. Where it differs from INSTRUCTION.md, INSTRUCTION.md takes precedence. The original text, word for word:

> - 3 — кандидат закрывает все или почти все обязательные требования вакансии (засчитываются синонимы, другие названия и навыки, которые видны из описания задач), опыт той же направленности;
> - 2 — закрывает большую часть обязательных требований, но есть заметный пробел: нет одного-двух важных навыков или опыта меньше требуемого;
> - 1 — совпадение частичное: смежная роль или много пробелов, но часть требований закрыта;
> - 0 — другая специализация или нет ключевой компетенции вакансии.
> - Поле «Грейд», формат работы и зарплата на оценку не влияют. Если вакансия требует стаж, сравнивай его с годами работы в профиле.

English translation:

> - 3 — the candidate meets all or almost all must-have requirements of the vacancy (synonyms, other names, and skills that are visible from the task descriptions count); experience in the same field;
> - 2 — meets most must-have requirements, but there is a noticeable gap: one or two important skills are missing, or the experience is shorter than required;
> - 1 — partial match: an adjacent role or many gaps, but some requirements are met;
> - 0 — a different specialization, or the key competence of the vacancy is missing.
> - The «Грейд» ("grade") field, work format and salary do not affect the score. If the vacancy requires a length of experience, compare it with the years of work in the profile.

Rule for the rationale: one short phrase of at most 12 words. If the annotator hesitated between two neighbouring scores, the phrase starts with the word «сомнение» ("doubt"). In this protocol, a "doubt" or a "doubtful pair" is a pair whose rationale starts with this word. In `llm_labels.csv` the word is always followed by a colon («сомнение:»). In `llm_labels_rerun.csv` (section 9) it is followed by a comma («сомнение,»).

## 4. Procedure

Each annotator went through its vacancies in order:

1. Read `annotation/INSTRUCTION.md`.
2. Printed the pairs of one vacancy.
3. Read the whole vacancy and wrote down its must-have requirements and its «будет плюсом» ("nice to have") items. These notes are collected without edits in `annotation/llm_requirements.md`.
4. Read each profile of this vacancy and gave a score with a rationale.

## 5. Results

**502 pairs in total.**

| Score | 0 | 1 | 2 | 3 |
|---|---:|---:|---:|---:|
| Pairs | 114 | 111 | 115 | 162 |
| Share | 22.7% | 22.1% | 22.9% | 32.3% |

**Pairs marked with a doubt: 118 (23.5%).**

By vacancy (vacancy titles are kept in the original Russian):

| Vacancy | Pairs | 0 | 1 | 2 | 3 | Doubt |
|---|---:|---:|---:|---:|---:|---:|
| v01 Junior Backend-разработчик (Python/Django) | 17 | 1 | 1 | 6 | 9 | 2 |
| v02 Senior Python Developer | 16 | 2 | 5 | 4 | 5 | 5 |
| v03 Java-разработчик middle | 20 | 9 | 3 | 3 | 5 | 5 |
| v04 Go-разработчик (Middle) | 15 | 6 | 0 | 2 | 7 | 2 |
| v05 C#/.NET-разработчик | 18 | 8 | 1 | 4 | 5 | 3 |
| v06 Frontend-разработчик (React / Next.js / React Native) | 18 | 1 | 10 | 3 | 4 | 3 |
| v07 Senior Frontend разработчик (РИДС) | 17 | 6 | 5 | 1 | 5 | 5 |
| v08 Fullstack разработчик Node.js/TypeScript | 15 | 0 | 8 | 2 | 5 | 3 |
| v09 IOS-разработчик | 16 | 8 | 1 | 3 | 4 | 2 |
| v10 Android-разработчик (Kotlin) | 15 | 5 | 1 | 4 | 5 | 4 |
| v11 DevOps-инженер Lead/Senior | 13 | 2 | 5 | 1 | 5 | 2 |
| v12 QA Automation Engineer (Python) | 17 | 6 | 3 | 4 | 4 | 3 |
| v13 Аналитик данных (Data Analyst) | 23 | 2 | 5 | 12 | 4 | 4 |
| v14 Аналитик данных (Senior) | 19 | 7 | 6 | 0 | 6 | 7 |
| v15 Data Scientist в команду RecSys | 17 | 2 | 2 | 8 | 5 | 5 |
| v16 Senior Data Scientist | 15 | 1 | 4 | 4 | 6 | 1 |
| v17 Data Engineer | 17 | 3 | 5 | 7 | 2 | 8 |
| v18 Продакт менеджер курьерского продукта / Senior Product manager | 20 | 12 | 1 | 3 | 4 | 1 |
| v19 Системный аналитик (Финтех,Гос.органы) | 14 | 3 | 2 | 9 | 0 | 5 |
| v20 Программист 1С (Junior) | 16 | 9 | 0 | 2 | 5 | 1 |
| v21 Финансовый аналитик | 18 | 1 | 1 | 5 | 11 | 3 |
| v22 Ведущий финансовый аналитик | 17 | 1 | 5 | 4 | 7 | 7 |
| v23 Global Financial Planning and Analysis Manager | 19 | 3 | 9 | 2 | 5 | 3 |
| v24 Бухгалтер МСФО | 14 | 0 | 6 | 5 | 3 | 4 |
| v25 Ассистент Аудитора | 16 | 0 | 2 | 6 | 8 | 1 |
| v26 Риск-менеджер (участник - брокер, дилер) | 20 | 9 | 2 | 3 | 6 | 5 |
| v27 Кредитный аналитик | 17 | 1 | 7 | 1 | 8 | 7 |
| v28 Аналитик еврооблигаций | 12 | 2 | 1 | 3 | 6 | 6 |
| v29 Главный специалист по ПОД/ФТ и ФРОМУ (юридические лица), Ozon Банк | 13 | 4 | 1 | 1 | 7 | 1 |
| v30 BI-аналитик | 18 | 0 | 9 | 3 | 6 | 10 |

## 6. What a human should check first

The annotators themselves marked the places where the interpretation is open to debate. The author decides on them.

- **The required experience in the vacancy header differs from the one in the requirements text:** v02, v07, v22, v23, v29, v30. The annotators compared the candidate's experience with the requirements text. In v29 and v30 such pairs are marked with a doubt.
- **v01:** experience above the required 1–3 years did not lower the score. Python developers without Django got 2.
- **v03:** the vacancy requires a technical university degree. But where the profile gives no education, the score was lowered only a little. Annotator F (v26–v30) also treated an empty education field as missing data, not as the absence of a degree.
- **v06:** the vacancy requires React Native and Expo. So a skilled web developer without them got 1.
- **v07:** agentic development (daily work with AI coding agents) is a key requirement of the vacancy. Frontend developers without it got 1, backend developers got 0.
- **v14 and v15:** the required skills are in the skill list, but the work experience is about something else or is shorter than required. Such pairs got 3 with a doubt.
- **v11–v15:** two candidates have all the skills but 1 year of experience where 3 years are required. They got 2 with a doubt.
- **v19:** no systems analyst in the pool has experience with government agencies, although the vacancy requires it. So v19 has no score 3. The education requirement was mostly not taken into account.
- **v24:** an accountant with IFRS (МСФО) but without English got 2. An accountant who in addition had about 2 years of experience where 3 are required got 1.
- **v25:** the vacancy invites accountants who want to move into audit. Accountants got 2, auditors got 3.
- **v27:** financial analysts without credit work with legal entities got 1, many of them with a doubt between 0 and 1.
- **v30:** candidates without ClickHouse but with a close alternative (Greenplum, «колоночные СУБД», "columnar DBMS") got 3 with a doubt.
- **Skills named only in the task descriptions.** They were counted under rule 3 (synonyms).
- **A profile whose skills match fully but whose jobs have no task descriptions:** 3 with a doubt.
- **a0151 (v10):** the job period is "2024–2022" (the years are in reverse order), and the profile gives no education although the vacancy requires it. The score is 3 with a doubt.

## 7. Limitations

- **One model made both the data and the labels.** Claude wrote the profiles, and the same model scored them, although without knowledge of the generation intent. The habits of the model can act on both sides. For example, it may recognise skills more easily in wording that it wrote itself. This is why a human check is necessary. Section 10 describes the human check of 80 pairs.
- **The six annotators are one model with the same instruction.** They cannot be treated as independent annotators. In the first run, one annotator labeled each pair. Repeatability was measured only on the 109 pairs of the second file (section 9).
- **The organizing session added the working interpretation of the scale** on top of INSTRUCTION.md. It may have moved the boundaries between 1 and 2 and between 2 and 3.
- **The same profile occurs in the pool of several vacancies.** Annotator C noted that it compared such a profile with the requirements of each vacancy separately.

## 8. Files

| File | Contents |
|---|---|
| `annotation/llm_labels.csv` | `pair_id`, `llm_score` (0–3), `rationale`; 502 rows in the order of `pool.csv`; UTF-8 with BOM |
| `annotation/llm_requirements.md` | the must-have requirements of each vacancy, as the annotators wrote them down |
| `annotation/llm_labels_rerun.csv` | relabeling (rerun) of the 109 pairs of `sheet_second.csv` (section 9): `pair_id`, `llm_score`, `rationale` in the order of `sheet_second.csv`; UTF-8 with BOM |
| `annotation/control.csv` | blind control for the author: all 56 pairs of vacancies v05, v21 and v26 in the format of `sheet_main.csv` (`pair_id`, `vacancy`, `profile`, empty `score`), in the order of `sheet_main.csv`; no LLM scores or rationales; UTF-8 with BOM |
| `annotation/human_check.csv` | the author's blind scores for 80 pairs (section 10): `pair_id`, `human_score` (0–3) |

To keep the control blind, the author should label `control.csv` before seeing `llm_labels.csv` for these three vacancies. After that, the two sets of labels for the 56 pairs can be compared.

## 9. Reliability

**This section measures only the agreement of the model with itself, not the correctness of the scores.** When the rerun was made, no human had checked any of the 502 scores, and `control.csv` was not labeled. The human check came later and covered 80 pairs, not all 502 (section 10). `control.csv` is still not labeled.

### 9.1. How the relabeling was done

- **Date:** 2026-11-23. **Model:** Claude Opus 5.5 (`claude-opus-5-5`). Both annotators reported this name.
- **Pairs:** all 109 pairs of `annotation/sheet_second.csv`, that is, vacancies v05, v09, v18, v21, v22, v26.
- **Annotators:** two new copies of the model with a fresh context. Neither of them took part in the first run.

  | Annotator | Vacancies in working order | Pairs |
  |---|---|---:|
  | R1 | v05, v21, v22 | 53 |
  | R2 | v18, v26, v09 | 56 |

- **Access:** the annotators were allowed to read only `annotation/INSTRUCTION.md` and `annotation/sheet_second.csv`. They were not allowed to open `llm_labels.csv`, `llm_requirements.md`, this protocol, the files of the first-run annotators, `pool_key.csv`, `data/`, `runs/`, `prep/` or the rest of the project, or the git history. Both annotators reported that they opened only the two permitted files.
- **Order of pairs:** different from the first run.
  - The order of vacancies was set with the seed 20261124.
  - The pairs inside each vacancy were shuffled with the seed `rerun-vNN` (Python `random.Random`) directly in the display command.
  - As before, the annotators worked vacancy by vacancy: read the vacancy, write down its must-have requirements, score its profiles.
- **Instruction:**
  - Each annotator first restated `INSTRUCTION.md` in its own words and then worked from this restatement.
  - They did **not** receive the common working interpretation of the scale from section 3. Apart from the order of pairs, this is the only difference from the conditions of the first run.
  - Both restatements keep the scale and all four rules without loss of meaning. R2 added «наличие может немного помочь» ("having them may help a little") to rule 4, and wrote the ban on opening other files as a separate item.
- **How the scores were given:** only by reading, without scripts, heuristics or counts of matches. A script displayed the pairs and, after the labeling, checked the format of the annotator's file.
- **Computation:** a script computed the agreement after both sets of labels were ready. The kappa was computed from the formula and checked against `sklearn.metrics.cohen_kappa_score(weights="quadratic")`. The results matched.

### 9.2. Results on 109 pairs

| Measure | Value |
|---|---|
| Quadratic weighted kappa (QWK, Cohen's kappa with quadratic weights) | **0.984** |
| Exact agreement | **94.5%** (103 of 109) |
| Agreement within ±1 | **100%** (109 of 109) |
| Cohen's kappa without weights (for reference) | 0.921 |

Confusion matrix: rows are the first run (`llm_labels.csv`), columns are the rerun (`llm_labels_rerun.csv`).

| | 0 | 1 | 2 | 3 | Total |
|---|---:|---:|---:|---:|---:|
| **0** | 39 | 0 | 0 | 0 | 39 |
| **1** | 0 | 10 | 1 | 0 | 11 |
| **2** | 0 | 1 | 17 | 4 | 22 |
| **3** | 0 | 0 | 0 | 37 | 37 |
| **Total** | 39 | 11 | 18 | 41 | 109 |

By vacancy:

| Vacancy | Pairs | Exact agreement | ±1 | QWK |
|---|---:|---:|---:|---:|
| v05 | 18 | 0.89 | 1.00 | 0.97 |
| v09 | 16 | 0.94 | 1.00 | 0.98 |
| v18 | 20 | 0.95 | 1.00 | 0.98 |
| v21 | 18 | 1.00 | 1.00 | 1.00 |
| v22 | 17 | 0.94 | 1.00 | 0.97 |
| v26 | 20 | 0.95 | 1.00 | 0.99 |

All six disagreements are one step apart. In five of the six, the rerun gave the higher score. The mean score is 1.52 in the first run and 1.56 in the rerun. On these pairs, the first run marked a doubt 21 times and the rerun 23 times. Among the 31 pairs where at least one of the two runs marked a doubt, 81% of the scores matched exactly.

The pairs that disagree are listed below. A human should check them first. The rationales are the original Russian text written by the model.

| Pair | Vacancy | First run | Rerun | First-run rationale | Rerun rationale |
|---|---|---:|---:|---|---|
| a0437 | v26 | 2 | 3 | сомнение: VaR, мониторинг, отчётность ЦБ есть, нет лимитов и НПР | риск 7 лет, VaR, мониторинг позиций, отчётность ЦБ |
| a0234 | v09 | 2 | 3 | сомнение: iOS 5 лет, нет Auto Layout и сетевого слоя | сомнение, iOS 5 лет, Swinject, Clean, SOLID, нет Auto Layout |
| a0380 | v22 | 1 | 2 | сомнение: экономист, нет PL/CF-отчётности и DCF | сомнение, бюджетирование, 1С, ценообразование, нет DCF и PL/CF |
| a0083 | v18 | 2 | 1 | сомнение: продакт 7 лет, нет логистики и SQL | сомнение, сильный продакт, но нет SQL и логистики |
| a0231 | v05 | 2 | 3 | сомнение: C#, WinForms, MS SQL, COM-порт есть, нет EF Core | сомнение, WinForms, MS SQL, COM-порт, но нет EF Core |
| a0315 | v05 | 2 | 3 | стек совпадает, но опыт 1 год вместо двух | сомнение, стек совпадает полностью, но опыт около года |

### 9.3. How to read these numbers

- These numbers show the **repeatability of one model**: two runs of Claude Opus 5.5 on the same texts, with a similar instruction, in a different order. The systematic errors of the model repeat in both runs. So high agreement does not mean that the scores are correct.
- The same model wrote the profiles and made both sets of labels. This section does not show how well its scores agree with a human's scores. Section 10 measures this agreement on 80 pairs.
- Four of the six disagreements are at the boundary between 2 and 3, and two are at the boundary between 1 and 2. In all six cases, the candidate lacks one or two must-have requirements or has less experience than required. Five of these six pairs are marked with a doubt in at least one run. The doubt mark seems to be a useful pointer to the pairs that a human should check first.

## 10. Human check

The author checked 80 pairs of the pool by hand. This is the human check of the plan "LLM pre-labeling + human check" (see the introduction). It covers 80 pairs, not all 502.

### 10.1. How the check was done

- **Blind:** the author scored each pair without seeing the LLM score or the LLM rationale.
- **Scale and instruction:** the same 0–3 scale and the same instruction, `annotation/INSTRUCTION.md`, as for the LLM annotators.
- **Sample:** 80 pairs in two strata.
  - 50 random pairs out of the 118 doubtful pairs, that is, pairs whose LLM rationale contains «сомнение» ("doubt"). In all 118 pairs the rationale starts with «сомнение:».
  - 30 random pairs out of the other 384 pairs: 8, 7, 7 and 8 pairs with LLM score 0, 1, 2 and 3.

  | Stratum | Pairs in the pool | Pairs in the sample | LLM score 0 | LLM score 1 | LLM score 2 | LLM score 3 |
  |---|---:|---:|---:|---:|---:|---:|
  | Doubtful | 118 | 50 | 3 | 13 | 21 | 13 |
  | Other | 384 | 30 | 8 | 7 | 7 | 8 |
  | Total | 502 | 80 | 11 | 20 | 28 | 21 |

- **Selection:** the code is `analysis/select_human_check.js`. It reads all 502 pairs in the row order of `annotation/sheet_main.csv`, with the LLM score and rationale from `annotation/llm_labels.csv`. The vacancy of a pair is the first 3 characters of its vacancy cell (v01–v30).
  - **Random numbers:** a linear congruential generator with seed 20261204: s = (s × 1103515245 + 12345) mod 2^31, random number = s / 2^31. One generator serves the whole script. It is computed in JavaScript double precision, as in the original code: the product can exceed 2^53 and is rounded. An exact integer version would select other pairs.
  - **Doubtful pairs, round-robin over the vacancies:** the script shuffles all 118 doubtful pairs once (Fisher–Yates) and groups them by vacancy, keeping the shuffled order. Then it goes over the vacancies in order v01…v30 and takes one pair from each vacancy that still has pairs, round after round, until it has 50 pairs.
  - **Other pairs, 8/7/7/8 by LLM score:** for LLM scores 0, 1, 2 and 3 in this order, the script shuffles the other pairs with that score and takes the first 8, 7, 7 and 8.
  - **Order of the random calls:** first the shuffle of the doubtful pairs, then the four shuffles of the other pairs.
  - **Output:** the 80 pairs sorted by vacancy, then by `pair_id`. This is the row order of `annotation/human_check.csv`. `reproduce.sh` runs `node analysis/select_human_check.js --check` and stops if the selected pairs or their order differ from the file. `analysis/human_check.py` also checks the composition in the table above.
- **Scores:** `annotation/human_check.csv`, columns `pair_id` and `human_score` (0–3), one row per checked pair.

### 10.2. What the sample can and cannot show

The sample over-represents doubtful pairs: they are 50 of the 80 pairs in the sample, but 118 of the 502 pairs in the pool. The sample also evens out the LLM scores. So the agreement on these 80 pairs is not an estimate of the agreement on the whole pool, unless the pairs are reweighted. For this reason, `results/human_check.md` reports the two strata separately, and adds an estimate for the whole pool in which the 80 pairs are reweighted to the sizes of their strata.

### 10.3. Results

The results are in `results/human_check.md`. This protocol does not repeat the numbers. For all 80 pairs, for the doubtful pairs and for the other pairs, the report gives:

- exact agreement;
- agreement within ±1;
- quadratic weighted Cohen's kappa (QWK) with a 95% bootstrap confidence interval;
- the 4×4 confusion matrix (author's score against LLM score);
- agreement on binary relevance (relevant = score ≥ 2).

The report also gives a sensitivity analysis. For the 80 checked pairs, the author's scores replace the LLM scores. Then all metrics of all methods are recomputed with the same bootstrap. This shows how much the comparison of the methods depends on the LLM scores of these pairs.
