# Data format

The format is the same for all methods: the v1 baseline and the Python methods tfidf, bm25, e5. Section 4 describes how the data are passed to v1. `docs/HARNESS.md` describes how the harness works.

## 1. General rules

- Encoding UTF-8, format JSONL: one JSON object per line; empty lines are skipped.
- All fields are required. Where allowed, the value can be `null`, an empty string or an empty array.
- `id` is unique within the file.
- Before a run, the harness checks both files ([harness/lib/schema.js](../harness/lib/schema.js)). On any error, it stops and prints `file:line: description`.

## 2. `data/vacancies.jsonl`

```json
{"id":"fx-vac-01","title":"Middle Python-разработчик (платежи)","domain":"it","text":"Middle Python-разработчик в команду платежей. Django или FastAPI, …","source_url":null}
```

| Field | Type | Allowed values | Passed to methods |
|---|---|---|---|
| `id` | string | non-empty, unique | no (key for `runs/`) |
| `title` | string | any | no |
| `domain` | string | `"it"` \| `"finance"` | no |
| `text` | string | non-empty | **yes**, as the query text |
| `source_url` | string \| null | source URL or `null` | no |

All methods get one string: the vacancy text ([harness/lib/lomo_row.js](../harness/lib/lomo_row.js), `vacancyQuery`; `vacancy_text` in `methods/common.py`). Therefore `title` is **not** added to the text. If the title is important, it must be part of `text`.

An empty text or a text longer than 4000 characters is not an error, but the harness prints a warning: in the original environment, v1 got a non-empty query of up to 4000 characters. The harness calls the ranking function directly and does not truncate the text.

### 2.1. Where `data/vacancies.jsonl` comes from

`node prep/build_vacancies.js` (`npm run build:vacancies`) builds the file from two sources:

- `data/raw_manual/vacancies.txt` — vacancies from hh.ru, copied by hand: blocks `=== vNN` with the fields `category`, `grade`, `url`, `published`, `company`, `title`, `text`. The file does not change. The script checks its SHA-256. `data/raw_manual/vacancies_old.txt` is the first version, with one vacancy v21; it is not used in the build.
- `prep/vacancy_cleaning.js` — which lines and line fragments of the source `text` are kept. The rules are at the top of the file.

How the fields are built:

- `text` = `title` + the kept lines of the source `text` in the source order, one per line. The text is not paraphrased: whole lines or fragments that end at a sentence boundary are kept. The script checks that each fragment occurs word for word in the source. Empty lines and U+200B characters are removed.
- `domain`: `"it"` for v01–v20, `"finance"` for v21–v30.
- `source_url`: the value of `url` if it is an `http(s)://` link, otherwise `null`. At the moment, only v21 has `null` (`url: TODO`).

The script stops and writes nothing if a block has a missing field or an `id` repeats. For a text longer than 4000 characters, it only prints a warning: such a text is not truncated. `node prep/build_vacancies.js --removed` also prints the removed lines.

### 2.2. `data/vacancies_meta.jsonl`

Vacancy fields that are not passed to the methods. One line per vacancy; the order and `id` are as in `data/vacancies.jsonl`.

```json
{"id":"v01","category":"Backend Python","grade":"junior","company":"ООО ТЛ Групп","published":null,"raw_text_length":2300,"text_length":1828,"notes":[]}
```

| Field | Type | Value |
|---|---|---|
| `id` | string | as in `data/vacancies.jsonl` |
| `category` | string | category from the source, for example `Backend Python`, `FP&A` |
| `grade` | string | grade from the source: `junior`, `middle` or `senior` |
| `company` | string | employer |
| `published` | string \| null | publication date `YYYY-MM-DD`; `null` if the source has `нет` ("no"). Values that are not in the source are set by `metaOverrides` in `prep/vacancy_cleaning.js`, with the source of the value: for v21, the date 2026-10-26 is taken from `data/raw_manual/vacancies_old.txt` |
| `raw_text_length` | integer | length of the source `text` (`trim().length`) |
| `text_length` | integer | length of the final `text` in `data/vacancies.jsonl`, computed the same way |
| `notes` | string[] | remarks about the source: `url` is not a link, there is no line «Ключевые навыки» ("Key skills") |

## 3. `data/profiles.jsonl`

```json
{"id":"fx-A","title":"Backend-разработчик","grade":null,"format":null,"salary_rub":null,"lomo_level":0,"skills":["Python","FastAPI","PostgreSQL","RabbitMQ"],"experience":[{"company":"","role":"Backend-разработчик","start_year":2023,"end_year":null,"description":""}],"education":[],"summary":""}
```

| Field | Type | Allowed values |
|---|---|---|
| `id` | string | non-empty, unique |
| `title` | string | profile title (current or desired role) |
| `grade` | string \| null | `intern`, `junior`, `middle`, `senior`, `lead` (the grades that v1 understands: `GRADES`, line 117) or `null` |
| `format` | string \| null | one or more of `remote`, `office`, `hybrid`, separated by commas without spaces, for example `"remote,hybrid"` (this is how v1 reads the field `work_format`), or `null` |
| `salary_rub` | integer \| null | expected salary in rubles per month, ≥ 0, or `null` |
| `lomo_level` | integer | 0–3, verification level of the profile. The field has this name because v1 reads it under this name. The v1 verification bonus depends on the level (section 4) |
| `skills` | string[] | non-empty strings **without `,` and `;`**: v1 gets the skills as one comma-separated string and splits it at `,` and `;` |
| `experience` | object[] | `{company: string, role: string, start_year: integer\|null, end_year: integer\|null, description: string}`; `end_year: null` means the current job |
| `education` | object[] | `{university: string, program: string, degree: string\|null}`; recommended values of `degree`: `bachelor`, `master`, `specialist`, `phd`, `other` |
| `summary` | string | free "about me" text |

### 3.1. Where `data/profiles.jsonl` comes from

`node prep/generate_profiles.js` (`npm run build:profiles`) builds 360 synthetic profiles. The script uses only built-in Node modules. The seed `SEED = 20261119` is at the top of the file: with the same seed, the files are identical byte for byte. Data for the generator:

- `prep/profile_catalog.js` — how skills are written in resumes (synonyms, abbreviations, Russian and English, different letter case), 39 roles, the requirements of each of the 30 vacancies (required skills, «будет плюсом» ("nice to have") skills, a near analog, two adjacent roles), universities, programs, employers, salaries;
- `prep/phrase_bank.json` — 5–10 experience phrases and 3 "about me" phrases per role, in the dry style of hh.ru resumes;
- `prep/special_profiles.js` — data for the two special types: for each required skill, other common forms and ordinary task phrases; skill forms from the vacancy texts that are not in the catalog (`VACANCY_FORMS`); forbidden "riddles" (`RIDDLE_PATTERNS`); 30 lexical traps;
- `prep/term_match.js` — word comparison that takes word endings into account, for the checks of these types: «управленческого учёта» ("management accounting", genitive) matches «управленческий учёт», but «аудитор» ("auditor") does not match «аудит» ("audit"); function words («в», «для», «и»: "in", "for", "and") are skipped in the comparison; for paraphrases, a version number at the end of a word does not make it a different name («Python3» = «Python»).

Pool composition:

| Type | Count | What it is |
|---|---|---|
| strong | 3 per vacancy, 90 | the same role, all required skills, experience not less than required and within the vacancy grade |
| near | 2 per vacancy, 60 | the same role; in the first profile, one required skill is replaced with an analog (the replaced skill is not mentioned anywhere in the profile); the second profile has 1–2 years less experience |
| adjacent | 2 per vacancy, 60 | a neighboring role, 2–3 skills in common with the vacancy |
| paraphrase (`paraphrase`) | 1 per vacancy, 30 | a strong candidate of the same role, written as an ordinary resume, but no required skill is named the way the vacancy names it. About half of the required skills are named with another common form: an abbreviation or jargon (Postgres, k8s, TS), a Russian name instead of an English one or the other way round, or a generic term (реляционные СУБД ("relational DBMS"), контейнеризация ("containerization"), CI). The others are mentioned only in the task descriptions, in ordinary words. Riddles in place of a tool name («фреймворк от <компании>», "a framework from <company>") are forbidden. The generator checks that the profile has no form that the vacancy uses for a required skill: neither catalog variants found in the vacancy text nor forms from `VACANCY_FORMS`. The check takes word inflection into account |
| lexical trap (`lexical_trap`) | 1 per vacancy, 30 | a different role with many words in common with the vacancy, but without the key competence: the skills from `lacks` are not mentioned anywhere. The number of word stems in common with the vacancy is at least 80% of the mean for the strong profiles of the same vacancy |
| background | 90 | not tied to a vacancy: 54 in roles that no vacancy has (designer, HR, marketer, lawyer and others), 36 in the roles of the vacancies |

Rules that the generator checks itself:

- The `id` values from `p001` to `p360` are assigned in random order; the file is sorted by `id`. Neither the `id`, nor the line order, nor the profile text shows the type or the target vacancy.
- No profile line matches the vacancy text (source or cleaned) in 6 or more consecutive words. Letter case, the letter «ё» and punctuation are ignored. A profile with a match is generated again, and the phrase bank is checked separately.
- `lomo_level = 2` for all profiles. `grade` follows from the years of experience (0 years — `intern`, 1–2 — `junior`, 3–5 — `middle`, 6+ — `senior`, from 9 years sometimes `lead`), except for the contradiction subset.
- About 20% of the profiles (71) get a hyphenated title, for example «Python-разработчик» ("Python developer"). The v1 tokenizer does not split such words.
- 85% of the profiles (306) have `education`.
- Each word of a profile comes from the generator sources (catalog, phrase bank, special types). There are no signs of joining errors: no missing space after a period, no repeated words, no leftover placeholders.
- The subsets of incomplete profiles, contradictions and skills only in experience are chosen among the 300 profiles of the first four types. These 300 profiles are the same as in the first version of the pool in everything except `id` and `display_name`. Paraphrases and lexical traps stay complete and free of contradictions.

### 3.2. `data/profiles_meta.jsonl`

Generation intent and subset flags. These are **not relevance labels**: scores come from a separate blind labeling. The file is not passed to the methods. One line per profile, in the order of `data/profiles.jsonl`.

| Field | Value |
|---|---|
| `id` | as in `data/profiles.jsonl` |
| `display_name` | an invented "first name last name" from common Russian names; only here, the profile schema has no names |
| `type` | `strong`, `near`, `adjacent`, `paraphrase`, `lexical_trap` or `background` |
| `target_vacancy` | `vNN` for all types except background; `null` for background profiles |
| `role_category`, `role_label`, `domain` | role from `prep/profile_catalog.js`; `domain`: `it`, `finance` or `other` |
| `years_experience` | years of experience by design |
| `near` | for near profiles: `{"kind":"skill_analog","replaced":…,"with":…}` or `{"kind":"less_experience","required_years":…,"years":…}`; otherwise `null` |
| `shared_with_vacancy` | for adjacent profiles and lexical traps: skills in common with the vacancy; otherwise `null` |
| `paraphrased` | for paraphrases: how each required skill is expressed — `{"as":"alt","text":…}` (another form in the skills) or `{"as":"task","text":…}` (a task in the experience) |
| `lacks` | for lexical traps: skills that the profile does not have |
| `lexical_overlap` | number of word stems in common with the text of the target vacancy (3 letters or longer, without function words); `null` for background profiles |
| `incomplete` | `empty_skills`, `empty_descriptions`, `empty_summary` (10 profiles each) or `null` |
| `contradiction` | `overlapping_periods`, `end_before_start`, `senior_one_year` (5 each) or `null` |
| `namesake_group` | `n01`…`n10` for 10 pairs with the same `display_name` and different roles; otherwise `null` |
| `hyphen_title` | the title contains a hyphenated word |
| `skills_only_in_experience` | skills that are only in the experience descriptions and not in `skills` |
| `has_education` | whether there are `education` entries |

## 4. How the fields get into v1

v1 gets a candidate as an object with its own fields (`normalizeCandidate` and `candidateText`, lines 331–366 of the engine). `toLomoRow` in [harness/lib/lomo_row.js](../harness/lib/lomo_row.js) does the conversion. `docs/METHODS.md`, section 3, describes how the Python methods build the profile text.

| Shared format | v1 candidate field | How v1 uses it |
|---|---|---|
| `id` | `id`, `public_id` | identifier |
| `title` | `job_title` | candidate text |
| `skills` | `skills` = `skills.join(', ')` | candidate text; tokens from domain clusters get weight ×2.5 |
| `summary` | `about` | candidate text |
| `experience[]` | `work_exp[] = {company, role, period, desc}`; `period` = `"<start_year>–<end_year or н.в.>"` (`н.в.` = "to present") | candidate text: `role`, `company`, `desc`; `period` is not used in the score |
| company of the entry with `end_year: null` | `current_job` | candidate text |
| `education[0].university` | `edu_place` | candidate text |
| `education[*].program`, `degree`, universities from the 2nd on | **not passed**: v1 has one field `edu_place` | — |
| `grade` | `grade` (`null` → `''`) | grade multiplier and candidate text |
| `format` | `work_format` (`null` → `''`) | candidate text; the format filter is turned off (`docs/HARNESS.md`) |
| `salary_rub` | **not passed**, `salary_expectations = ''` | this turns off the salary filter and the salary penalty (`docs/HARNESS.md`) |
| `lomo_level` | `lomo_level` | `is_verified` (the filter is turned off) |
| `lomo_level` | `pass_status`, `work_status` (harness assumption) | level ≥ 2 → `pass_status = 'verified'`; level 3 → also `work_status = 'verified'`; the other statuses are `null`. From this come `verification_level` and the verification bonus |
| — | `full_name`, `location`, `vacancies`, `edu_year`, `avatar_url` = `''`; `looking_for_work = false`; `updated_at = null` | the shared format has no such fields; `looking_for_work = false` gives an active-search bonus of 0 to all |

## 5. `runs/<method>.jsonl`

One line per vacancy:

```json
{"vacancy_id":"fx-vac-01","engine":"backend_deterministic_v1","engine_returned":4,"ranked":[{"profile_id":"fx-A","score":99,"rank":1},…]}
```

| Field | Value |
|---|---|
| `vacancy_id` | vacancy `id` |
| `engine` | `backend_deterministic_v1` (v1) or `tfidf`, `bm25`, `e5` (Python methods) |
| `engine_returned` | how many profiles the method function itself returned. For v1, this is at most 40: the harness computes the rest of the list with the same engine functions (`docs/HARNESS.md`, section 4). The Python methods rank all profiles, so for them this is 360 |
| `ranked` | **all** profiles from `profiles.jsonl`, once each, in the method order |
| `ranked[].rank` | 1…N, position in the method order |
| `ranked[].score` | integer 0–99 on the method scale. The score is normalized relative to the best candidate of **this** vacancy (`docs/METHODS.md`, sections 2 and 4). Therefore scores are not directly comparable between vacancies or between methods; compare ranks instead. For v1 profiles beyond `engine_returned`, this is the score that the engine would give without the cut-off (usually ≤ 5 or outside the top 40) |

File name: `<out>/<method>.jsonl`, by default `runs/<method>.jsonl`. The smoke test writes to `runs/smoke/`.

## 6. Smoke-test fixtures (`data/fixtures/`)

- Vacancy `fx-vac-01`: a short text of a Python developer vacancy.
- Profiles `fx-A` … `fx-D` are built from short descriptions: the first item of the description → `title` (also `experience[0].role`), the listed technologies → `skills`, the years of experience → `experience[0].start_year` with `end_year: null`. The years used: A 2023, B 2024, C 2022, D 2022.
- The experience "2.5 years" (B) cannot be expressed in whole years, so 2024 is used. v1 does not use the period in the score.
- Everything that the descriptions do not have is left empty and the same for all four: `company: ""`, `description: ""`, `summary: ""`, `education: []`, `grade: null`, `format: null`, `salary_rub: null`, `lomo_level: 0`.
