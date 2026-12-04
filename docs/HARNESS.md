# Harness for running the v1 baseline

The harness runs the v1 baseline (`engines/backend_deterministic_v1.js`) on the shared data and saves its output in the shared format (`docs/DATA_SCHEMA.md`, section 5). The engine file is not changed. `docs/METHODS.md`, section 2, describes how v1 itself works. References like `v1:478` are line numbers in the engine file.

## 1. Running

```bash
node harness/run.js --engine all                                            # data/ → runs/backend_deterministic_v1.jsonl
node harness/run.js --engine all --data data/fixtures --out runs/smoke && node harness/smoke_table.js   # smoke test
node harness/selftest.js                                                    # self-test on synthetic data
node harness/sanity_table.js                                                # runs/sanity_ranks.md
```

Engine name: `backend_deterministic_v1` or `v1`. `all` runs all connected adapters; at the moment this is only v1. Only built-in Node modules are used. Tested on Node v24.14.1.

## 2. Contents

| File | Purpose |
|---|---|
| `harness/run.js` | CLI: reads and checks the data, calls the adapter, writes `runs/<engine>.jsonl` |
| `harness/lib/schema.js` | check of the shared format |
| `harness/lib/lomo_row.js` | profile → candidate in the v1 format, vacancy → query text |
| `harness/lib/load_engine.js` | SHA-256 check and loading of the engine in memory |
| `harness/lib/consistency.js` | check that the full ranking starts with the engine's own output |
| `harness/adapters/backend_deterministic_v1.js` | v1 adapter |
| `harness/adapters/v1_scoring.js` | list of the internal v1 functions and building of the query context; also used in `analysis/v1_explain.js` |
| `harness/adapters/common.js` | parameters that turn off the hard filters, and the output format |
| `harness/smoke_table.js` | smoke-test table |
| `harness/sanity_table.js` | sanity check on the synthetic pool: mean ranks of strong, near, adjacent and background profiles from `data/profiles_meta.jsonl`; writes `runs/sanity_ranks.md`. This is not a metric |
| `harness/selftest.js` | self-test |

## 3. Loading the engine

Before loading, the harness compares the SHA-256 of the file with the value in `engines/SOURCES.md`. If the file was changed, the run stops (`readVerified` in `harness/lib/load_engine.js`).

v1 exports only `matchCandidates`, `tokenize`, `detectGradeFromText` and `extractMaxSalary` ([v1:505-510](../engines/backend_deterministic_v1.js#L505-L510)). To rank **all** profiles, the harness also needs internal functions (section 4). Therefore the file is loaded as follows (`loadEngine`):

- the source is compiled in memory as a CommonJS module with `vm.compileFunction(code, ['exports','require','module','__filename','__dirname'])`;
- one last statement is appended to the source **text** in memory: `module.exports.__harnessInternals = { tokenize, expandImplied, weightedTfFromMap, detectDomains, normalizeGrade, normalizeFormat, detectGradeFromText, extractMaxSalary, normalizeCandidate, scoreCandidate, normalizeScores }`. The module code runs without changes. The file on disk does not change, and the line numbers stay the same;
- the module gets its own `require` function. It throws an error for any module except the built-in `crypto`. v1 does not call `require` at all.

Why not other ways: a copy of the needed functions in a separate file would be a second, uncontrolled instance of the code. Appending the export in memory, together with the SHA-256 check, guarantees that exactly the file from `engines/` runs.

## 4. Full ranking instead of the top

The public function `matchCandidates` does not return all candidates. It returns the top 40 for any `maxResults` ([v1:478](../engines/backend_deterministic_v1.js#L478)), and then only candidates with `score > 5` if there are more than three results ([v1:494](../engines/backend_deterministic_v1.js#L494)).

For each vacancy, the adapter does two things:
1. It calls the **public function** `matchCandidates`.
2. It builds the **full ranking** with the engine's own functions (`scoreCandidate`, `normalizeScores`). It repeats the steps of `matchCandidates` without the cut-offs:
   - the query context is built as in [v1:459-471](../engines/backend_deterministic_v1.js#L459-L471) (`buildContext` in `harness/adapters/v1_scoring.js`);
   - sorting is by `rawScore` in descending order and is stable: for equal scores, the order of `profiles.jsonl` is kept;
   - normalization is relative to the best candidate of the whole set, as in the engine: the engine cuts the list after sorting, so the leader is the same.

Then `assertPrefix` ([harness/lib/consistency.js](../harness/lib/consistency.js)) checks that the first `engine_returned` positions of the full ranking match the output of the public function by profile, `score` and `rawScore`. If they differ, the run stops. This means that the query-context building rewritten in the adapter does not deviate from the engine, at least on the part that the engine returns itself.

## 5. Hard filters

The hard filters are turned off by the parameters `HARD_FILTERS_OFF` in [harness/adapters/common.js](../harness/adapters/common.js). If a filter still excludes a profile, the adapter stops the run.

| Filter | Code in v1 | How it is turned off |
|---|---|---|
| `verifiedOnly` | [v1:369](../engines/backend_deterministic_v1.js#L369) | `verifiedOnly: false` |
| `activeOnly` | [v1:370](../engines/backend_deterministic_v1.js#L370) | `activeOnly: false` (the default) |
| Format | [v1:371](../engines/backend_deterministic_v1.js#L371) | `format: ''`. The query format comes only from the parameter; it is not extracted from the vacancy text |
| Salary (> 1.2 × budget) | [v1:372](../engines/backend_deterministic_v1.js#L372) | `salary_expectations = ''` for all candidates. **Limitation:** the function always extracts the budget from the vacancy text internally ([v1:470](../engines/backend_deterministic_v1.js#L470)), and a parameter cannot set it to zero. The only way without changing the code or the vacancy text is to not pass the candidate's expectations. Because of this, the **salary penalty** ([v1:382-385](../engines/backend_deterministic_v1.js#L382-L385)) is also turned off: it depends on the same value |
| Grade | — | **In the code, this is not a filter** but a score multiplier (1.25 / 1.05 / 0.85 / 0.65; [v1:307-317](../engines/backend_deterministic_v1.js#L307-L317)). There is nothing to turn off. The harness passes `grade: ''`, and v1 detects the vacancy grade from the vacancy text; the multiplier stays part of the formula |

Input checks that the original environment did before calling the function (user role, query length, allowed filter values) are not applied: the harness calls the ranking function directly.

## 6. What stays in the score besides the text

The harness turns off only the hard filters and the salary penalty. The other parts of the formula work as in the code:

- **grade multiplier** — from the profile grade and the grade detected from the vacancy text;
- **domain bonus** — from the text tokens;
- **verification bonus** — from `lomo_level` through the assumption about document statuses (`docs/DATA_SCHEMA.md`, section 4): levels 0 and 1 — 0, level 2 — 4, level 3 — 8. All 360 profiles have level 2, so the bonus is the same for all (4) and does not affect the order;
- **active-search bonus** — 0 for all: the shared format has no `looking_for_work`.

## 7. Adapter assumptions

All assumptions are in [harness/lib/lomo_row.js](../harness/lib/lomo_row.js) and are listed in `docs/DATA_SCHEMA.md`, section 4:
- document statuses are derived from `lomo_level`;
- `edu_place` = the first university;
- `current_job` = the company of the entry with `end_year: null`;
- skills are joined with `', '`;
- query = only the vacancy `text`.

## 8. Checks

- `node harness/selftest.js`: 150 synthetic profiles, 3 vacancies. Each profile is ranked exactly once, ranks are 1…N, and a second run gives the same result. On each vacancy, the engine itself returned 40 of 150; the harness computed the rest. The prefix check passed, and a changed engine file is rejected.
- Smoke test: `data/fixtures/`, result in `runs/smoke/`.
