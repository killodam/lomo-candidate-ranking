# Ranking methods

The comparison has four methods: the v1 baseline (Node) and three Python methods — TF-IDF, BM25 and dense e5 embeddings. Each method ranks all 360 profiles for each of the 30 vacancies and writes `runs/<name>.jsonl` in the shared format (`docs/DATA_SCHEMA.md`, section 5).

## 1. Environment and running

```bash
bash reproduce.sh                                    # everything in order, including environment setup (README.md)
node harness/run.js --engine all                     # v1 → runs/backend_deterministic_v1.jsonl
node harness/run.js --engine rq3                     # RQ3 variants of v1 (section 8) → runs/backend_deterministic_v1_*.jsonl
.venv/bin/python methods/run_methods.py              # tfidf, bm25, e5; or: run_methods.py tfidf bm25
```

- The harness runs v1 on built-in Node modules; `npm install` is not needed (`docs/HARNESS.md`).
- The versions of the Python dependencies are pinned in `requirements.txt`. Tested on Python 3.10.11. The folder `.venv/` is not in git.
- On the first run, the e5 model is downloaded from Hugging Face (1.1 GB) into `~/.cache/huggingface`. The version of the model files is pinned to the commit `d128750597153bb5987e10b1c3493a34e5a4502a` (`E5_REVISION` in `methods/run_methods.py`). Therefore an update of the model on Hugging Face does not change the results.
- The script writes the running time and the number of truncated texts to `runs/methods_stats.json`.

| File | Purpose |
|---|---|
| `engines/backend_deterministic_v1.js` | the v1 baseline, unchanged (`engines/SOURCES.md`) |
| `engines/backend_deterministic_v1_fixtok.js` | v1 with the fixed tokenizer, for RQ3 (section 8) |
| `harness/` | runs v1 on the shared data (`docs/HARNESS.md`) |
| `methods/common.py` | data loading, profile text, tokenization, writing `runs/<name>.jsonl` with a format check |
| `methods/run_methods.py` | the methods `tfidf`, `bm25`, `e5` and time measurement |

## 2. The v1 baseline

v1 is the deterministic ranking function `backend-deterministic-v1` (`engines/backend_deterministic_v1.js`, 510 lines). It compares the token sets of the vacancy and the candidate, multiplies the similarity by a grade coefficient and adds bonuses. References like `v1:172` are line numbers in the file.

**Tokenization** (`tokenize`, v1:172-187). Punctuation marks are replaced with spaces, and the text is split into words. Each word is converted to lower case; `c++` → `cpp`, `c#` → `csharp`, `.net` → `dotnet`; all characters except letters, digits and `# . + _ -` are removed. The hyphen is kept, so «Python-разработчик» ("Python developer") is one token. Then the word is replaced by the synonym dictionary `SYNONYMS` (v1:1-71): for example, `питон` → `python`, `k8s` → `kubernetes`, `мсфо` → `ifrs` (IFRS), `аудитор` → `аудит` ("auditor" → "audit"). Tokens shorter than 2 characters and stop words (v1:109-115: «и», «опыт», «требования», «разработка» ("and", "experience", "requirements", "development") and others) are dropped. For Cyrillic tokens, a simple stemmer `stemRu` (v1:154-170) cuts off one ending from a fixed list.

The order of these steps has a side effect: the first step replaces "." and "#" with spaces, before `normalizeToken` and the synonym lookup see the word. Therefore «C#» becomes «c» and is dropped as too short, «F#» becomes «f», and «Node.js» becomes `node` + `javascript` (`js` → `javascript`). The entries `'c#'`, `'node.js'` and `'next.js'` of `SYNONYMS` are never reached. «.NET» survives as `net` → `dotnet`; «C++» survives because "+" is not replaced. Section 8 tests a fixed tokenizer.

**Implied skills** (`expandImplied`, v1:265-276). The dictionary `IMPLIED` (v1:73-91) adds related tokens: `django` → `python`, `backend`; `postgresql` → `sql`, `database`; `аудит` → `финансы`, `отчетность` ("audit" → "finance", "reporting"), and so on. A token that occurs in the text gets weight 1; a token that is only implied gets 0.6.

**Text vector** (`weightedTfFromMap`, v1:278-288). Each **unique** token enters the vector with weight 1 or 0.6. Repeats of a word do not increase its weight, and there is no IDF. Tokens from the domain clusters `CLUSTERS` (v1:93-102: frontend, backend, data, devops, finance, hr, marketing, legal) are multiplied by 2.5. The weights are divided by their sum.

**Candidate text** (`candidateText`, v1:352-366): name, job title, current company, skills, "about me", desired vacancies, city, grade, work format, university, and then the role, company and description of each job. `docs/DATA_SCHEMA.md`, section 4, shows which of these fields are filled in the experiment.

**Score** (`scoreCandidate`, v1:368-419):

1. Base: cosine similarity of the vacancy and candidate vectors × grade coefficient × 100. The vacancy grade is detected from the vacancy text (`detectGradeFromText`, v1:255-263: «тимлид», «senior», «мидл», «джун», «стажёр» ("team lead", "senior", "middle", "junior", "intern") and similar). The coefficient (`gradeMultiplier`, v1:307-317): grades are equal — 1.25; they differ by one step — 1.05; by two steps — 0.85; by three or more — 0.65; if the vacancy grade or the candidate grade is unknown — 1.
2. Salary penalty: if the candidate expects more than the budget from the vacancy text, the score goes down by at most 15. In the experiment, it is turned off (`docs/HARNESS.md`, section 5).
3. Bonuses, at most 25 in total:
   - domain bonus: for each domain found in the vacancy text, the function counts the candidate tokens from the cluster of that domain; bonus = min(count / 3 × 8, 12); the best domain is used;
   - verification bonus: 4, 8 or 12 for 1, 2 or 3 verified documents. In the experiment, all profiles get 4;
   - active job search bonus: 4. In the experiment, all profiles get 0.
4. Total: max(0, base − penalty + bonuses).

**Order and scale** (`matchCandidates`, v1:457-503; `normalizeScores`, v1:446-455). Candidates are sorted by the total score. Then the scores are converted to a 1–99 scale relative to the best candidate. The best candidate gets 99, 92, 84 or 74, depending on its score (≥ 60, ≥ 40, ≥ 20, less than 20); the others get proportional values. The public function returns the top 40 and drops candidates with a score ≤ 5. The harness computes the full ranking with the same engine functions (`docs/HARNESS.md`, section 4).

**What is turned off in the experiment:** the hard filters (verified only, active only, work format, salary) and the salary penalty (`docs/HARNESS.md`, section 5). The grade multiplier and the bonuses work as in the code.

## 3. Texts for the Python methods

**Vacancy** — the field `text` from `data/vacancies.jsonl`. v1 gets the same string (`harness/lib/lomo_row.js`, `vacancyQuery`).

**Profile** — built from the fields that v1 uses in the candidate text (`docs/DATA_SCHEMA.md`, section 4). Each field starts on a new line; empty fields are skipped. The order:

1. `title` (`job_title` in v1);
2. `skills` joined with `", "` (`skills` in v1);
3. for each job, in the order of the profile: `role`, `company`, `description` (`work_exp[].role/company/desc` in v1);
4. `education[0].university` (`edu_place` in v1; v1 does not get the other education entries);
5. `summary` (`about` in v1).

Differences from the candidate text in v1:

- `grade` and `format` are not in the text. v1 adds them to the candidate text, but in the experiment the filters on them are turned off.
- `current_job` is not added separately: the company of the current job is already in item 3.

The function `profile_text` in `methods/common.py` builds the text.

## 4. Python methods

| Method | How it works |
|---|---|
| `tfidf` | `sklearn.feature_extraction.text.TfidfVectorizer` with default parameters (`smooth_idf`, `norm="l2"`). Tokens are `\w+` words in lower case (`tokenize` in `common.py`). The vocabulary and IDF are built on the 360 profiles. Score: cosine similarity of the vacancy vector and the profile vector |
| `bm25` | `rank_bm25.BM25Okapi` with default parameters (`k1=1.5`, `b=0.75`, `epsilon=0.25`). The same tokens, then Snowball stemming (`snowballstemmer`): words with Cyrillic letters go through the Russian stemmer, words of Latin letters through the English stemmer, the others (digits, mixed) stay unchanged. Corpus: the 360 profiles; query: the vacancy text |
| `e5` | `intfloat/multilingual-e5-base` through `sentence-transformers` 3.3.1 on CPU. Texts are encoded with the prefixes `"query: "` (vacancy) and `"passage: "` (profile); the embeddings are normalized. Score: cosine similarity |

Common to all three:

- Profiles are sorted by score in descending order. For equal scores, the order of `data/profiles.jsonl` is kept (stable sort).
- `score` in the output file is the score converted to a 0–99 scale relative to the best profile of the vacancy (`round(99 × score / maximum)`), as in v1. Therefore scores of different vacancies and methods are not directly comparable; compare ranks instead.
- `engine_returned` equals the number of profiles: the methods rank all profiles.

## 5. Truncation of long texts in e5

The model truncates the input to `max_seq_length = 512` tokens, including special tokens. The lengths were counted with the model tokenizer, including the prefix:

| Texts | Longer than 512 tokens | Longest |
|---|---|---|
| vacancies | **12 of 30**: v01, v02, v03, v05, v06, v07, v14, v15, v17, v18, v23, v30 | 826 tokens |
| profiles | **0 of 360** | 279 tokens |

For these 12 vacancies, the model does not see the end of the text. Usually the end holds the last requirements, the «будет плюсом» ("nice to have") part and the line «Ключевые навыки» ("Key skills"). Cyrillic text splits into smaller tokens than Latin text, so the 512-token limit is reached already on texts shorter than 2000 characters: v01, with 1828 characters, is also truncated.

## 6. Ranking time

Measured on CPU: Apple M3, macOS, Python 3.10.11, torch uses 4 threads. The time is the mean over 30 vacancies with 360 profiles.

| Method | Index over 360 profiles, once | One vacancy with a ready index | One vacancy "from scratch" (index + query) |
|---|---:|---:|---:|
| `tfidf` | 0.010 s | 0.45 ms | 10.4 ms |
| `bm25` | 0.42 s | 10.6 ms | 0.43 s |
| `e5` | 14.4 s (encoding the profiles) | 333 ms | 14.7 s |

- **Index:** for `tfidf` — `fit_transform` on the profiles; for `bm25` — tokenization, stemming and building `BM25Okapi`; for `e5` — encoding the 360 profiles. Loading the e5 model (about 5–10 s) and one warm-up call are not included in the measurement.
- **One vacancy:** processing the vacancy text, computing the scores of all profiles, and sorting into an output record.
- **For comparison:** the harness processes 30 vacancies × 360 profiles with v1 in about 1.8 s, that is, about 60 ms per vacancy. This number includes the call of the public function, the full ranking and the consistency check (`docs/HARNESS.md`, section 4).

The table shows one of the runs. The numbers of the last run are in `runs/methods_stats.json`. They change noticeably from run to run, depending on the machine load: in another run, encoding the profiles with e5 took 22.8 s, and one vacancy took 380 ms. Compare the orders of magnitude: tfidf takes fractions of a millisecond, bm25 tens of milliseconds, e5 hundreds of milliseconds per vacancy with a ready index and tens of seconds to encode the profiles.

## 7. Known limitations

**e5 truncates 12 vacancies of 30.** The model sees only the first 512 tokens, including the prefix "query: ". The end of these vacancies does not enter the score. Usually the end holds the last requirements, the «будет плюсом» ("nice to have") part and the line «Ключевые навыки» ("Key skills"):

| Vacancy | Title | Characters | e5 tokens |
|---|---|---:|---:|
| v01 | Junior Backend-разработчик (Python/Django) | 1828 | 523 |
| v02 | Senior Python Developer | 2193 | 611 |
| v03 | Java-разработчик middle | 2161 | 597 |
| v05 | C#/.NET-разработчик | 2466 | 706 |
| v06 | Frontend-разработчик (React / Next.js / React Native) | 3170 | 826 |
| v07 | Senior Frontend разработчик (РИДС) | 2526 | 703 |
| v14 | Аналитик данных (Senior) | 2824 | 714 |
| v15 | Data Scientist в команду RecSys | 2060 | 555 |
| v17 | Data Engineer | 1856 | 579 |
| v18 | Продакт менеджер курьерского продукта / Senior Product manager | 2360 | 614 |
| v23 | Global Financial Planning and Analysis Manager | 3015 | 727 |
| v30 | BI-аналитик | 2717 | 682 |

The profiles are shorter than the limit: the longest has 279 tokens, so none is truncated. Vacancies shorter than 2000 characters are truncated too, for example v01 and v17: Cyrillic text splits into smaller tokens than Latin text.

**Grade and format are not in the profile text of the Python methods.** v1 adds `grade` and `work_format` to the candidate text (`docs/DATA_SCHEMA.md`, section 4), but the Python methods do not (section 3). Therefore words like "Senior" or "remote" in the grade and format fields do not match the vacancy words for the Python methods. In the experiment, the filters on grade and format are turned off. But the grade multiplier in v1 stays, so on this point the comparison with v1 is not fully equal.

**The phrase bank is small.** Each role has 5–10 experience phrases and 3 "about me" phrases (`prep/phrase_bank.json`). Profiles of one role often repeat the same sentences. This is probably why it is easier for the methods to tell roles apart than to tell candidates apart within a role: words from the bank occur in many profiles, and their IDF is lower than it would be in diverse real resumes. Most likely, this affects tfidf and bm25 the most. This was not measured separately.

## 8. RQ3: the tokenizer and the dictionaries of v1

Four variants of v1 test how much its quality depends on the tokenizer and on the two dictionaries. They run through the same harness as v1 (`harness/adapters/v1_family.js`, `docs/HARNESS.md`, section 9) on the same 30 vacancies and 360 profiles. `analysis/rq3_tokenizer.py` evaluates them on the same pool and labels: `results/rq3_tokenizer.md`, `results/rq3_tokenizer.csv`. `analysis/v1_errors.py` analyses the errors of v1: `results/v1_errors.md`.

| Variant | Run file | What changes against v1 |
|---|---|---|
| `v1-fixtok` | `runs/backend_deterministic_v1_fixtok.jsonl` | the tokenizer (below); the engine file is `engines/backend_deterministic_v1_fixtok.js` |
| `v1-nosyn` | `runs/backend_deterministic_v1_nosyn.jsonl` | the dictionary `SYNONYMS` is empty |
| `v1-noimpl` | `runs/backend_deterministic_v1_noimpl.jsonl` | the dictionary `IMPLIED` is empty |
| `v1-nodict` | `runs/backend_deterministic_v1_nodict.jsonl` | both dictionaries are empty |

**Fixed tokenizer.** Only the function `tokenize` changes; the dictionaries, the weights and the scoring stay the same text as in v1 (`engines/SOURCES.md`). The new tokenizer works on the lower-case text and:

1. turns C++, C#, F# and .NET into `cpp`, `csharp`, `fsharp`, `dotnet` before the punctuation is removed. «С» typed as a Cyrillic letter counts too: v05 writes «С#» this way in its line «Ключевые навыки» ("Key skills"). «ASP.NET» gives `asp` and `dotnet`, as in v1. «1С» typed with a Cyrillic «С» becomes `1c`, the spelling of the finance cluster; v1 gives `1с`, which matches neither the cluster nor «1C» typed in Latin;
2. makes one token of «<name>.js» and «<name>js». The spelling follows the dictionaries, so that the new token matches them: a `SYNONYMS` entry for «<name>js» first (`reactjs` → `react`, `nextjs` → `nextjs`), then «<name>js» if a dictionary has it (`nodejs`, `nestjs`), then «<name>» if a dictionary has it (`vue`, `express`), otherwise «<name>js» (`threejs`). So «Node.js», «node.js» and «NodeJS» all give `nodejs`; «Vue.js» and «VueJS» give `vue`; «Next.js» gives `nextjs`. The dictionaries are only read, not changed;
3. splits words at hyphens: «Python-разработчик» ("Python developer") gives `python` and `разработчик`, «SQL-запросы» ("SQL queries") gives `sql` and `запросы`. The parts then go through the v1 steps as before (synonyms, stop words, stemmer).

The fix changes the token set of 29 of 30 vacancy texts and 309 of 360 profile texts; hyphens cause most of it. What the «1С» rule changes: `results/v1_errors.md`, last section.

**Dictionary ablations.** `harness/adapters/v1_ablations.js` loads the unchanged v1 file (SHA-256 checked) and empties `SYNONYMS`, `IMPLIED` or both in the memory of the loaded module, before the first run. Without `SYNONYMS`, a word stays as it is: «питон» stays `питон`, «k8s» stays `k8s`, «мсфо» stays `мсфо` and no longer matches `ifrs` in the finance cluster. Without `IMPLIED`, a profile vector holds only the tokens of its own text. Everything else is v1, including its tokenizer.

**"v1 with IDF".** Only for the error analysis, `analysis/v1_diagnostics.js` ranks the profiles with one more change: every token weight in both vectors is multiplied by idf(t) = ln((1 + 360) / (1 + df(t))) + 1, where df(t) is the number of profiles whose v1 token map has t. The rest of the score is the v1 formula. Before it ranks, the script checks that the same code without IDF gives exactly the engine's own score for all 30 × 360 pairs. This variant is not a method of the comparison; it only checks the cause "no IDF" in `results/v1_errors.md`.

