# Source of the v1 baseline

`backend_deterministic_v1.js` is the ranking function `backend-deterministic-v1` (for its origin, see the paragraph "About the v1 baseline" in `README.md`). The file was extracted from git with the command `git show <commit>:src/services/matching.js` and **was not changed**. The line numbers are the same as in the original. Extraction date: 2026-11-08.

| Field | Value |
|---|---|
| Version identifier | `engineVersion: 'backend-deterministic-v1'` (line 483) |
| Path in the source repository | `src/services/matching.js` |
| Last commit that changed the file | `63dc074992ed8d2887ad00b2ba4ca2848a703068` (2026-07-06) |
| Git blob | `91345cdf899141d27e548a0e42a49743e6f9299a` |
| Lines | 510 |
| SHA-256 | `e157434191e6c000b8f827e75d04f5ed177e2a8eb67103a87779ed0bb0c42fab` |

Before each run, the harness compares the SHA-256 of the file with this value (`harness/lib/load_engine.js`). It does not load a changed file.

## Notes

- In the history of the source repository, the identifier `backend-deterministic-v1` had three versions of the file: 2026-05-12, 2026-07-05 and 2026-07-06. The `engineVersion` line did not change between them. This repository uses the last version.
- The file has no `require` calls and does not depend on other modules. It exports `matchCandidates`, `tokenize`, `detectGradeFromText`, `extractMaxSalary` (lines 505–510).
- How v1 works: `docs/METHODS.md`, section 2. How the harness runs it: `docs/HARNESS.md`.

# v1 with the fixed tokenizer (RQ3)

`backend_deterministic_v1_fixtok.js` is not from the product. It was made for RQ3 from `backend_deterministic_v1.js` and differs from it in two places only:

- the function `tokenize` (v1 lines 172–187) is replaced by the block between the comments `---- v1-fixtok: begin` and `---- v1-fixtok: end`;
- `engineVersion` is `'backend-deterministic-v1-fixtok'`.

The dictionaries, the weights and the scoring are the same text as in v1. `harness/selftest.js` checks this: it puts the v1 `tokenize` and the v1 `engineVersion` back into the file and compares the result with `backend_deterministic_v1.js` character for character. What the new tokenizer changes: `docs/METHODS.md`, section 8.

| Field | Value |
|---|---|
| Version identifier | `engineVersion: 'backend-deterministic-v1-fixtok'` |
| Lines | 564 |
| SHA-256 | `c02cbf6cfa7ed0de8c1071ef2d16afd235990d8b95cd4c3633ea69b81d9d67c7` |

The harness checks this SHA-256 before each run, as for v1 (`harness/lib/load_engine.js`).
