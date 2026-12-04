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
