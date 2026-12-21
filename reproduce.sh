#!/usr/bin/env bash
# Rebuilds every derived file from scratch, including results/metrics.csv,
# and compares the result with the version in the repository.
#
# Inputs (the script does not change them):
#   data/raw_manual/vacancies.txt         hh.ru vacancies, copied by hand
#   prep/                                 vacancy cleaning and the profile generator (seeds at the top of the files)
#   engines/backend_deterministic_v1.js   the v1 baseline, checked by SHA-256
#   engines/backend_deterministic_v1_fixtok.js   v1 with the fixed tokenizer (RQ3), checked by SHA-256
#   annotation/llm_labels.csv             relevance labels (LLM labeling)
#   annotation/llm_labels_rerun.csv       LLM relabeling of 109 pairs (for agreement)
#   annotation/human_check.csv            the author's blind labels for 80 pairs
#
# Steps:
#   0. save copies of the derived files from the repository to a temporary folder;
#   1. create .venv and install requirements.txt;
#   2. delete the derived files;
#   3–9, 11–13. rebuild them in order;
#   10. check that analysis/select_human_check.js selects exactly the pairs of
#       annotation/human_check.csv, in the same order;
#   14. compare the new files with the saved copies byte for byte.
# Exit code 0: everything matches; 1: a difference or an error.
#
# Needs Node >= 18 and Python 3.10–3.12 (tested with Node 24.14.1 and Python 3.10.11).
# Another Python interpreter: PYTHON=python3.10 bash reproduce.sh
# On the first run the e5 model (about 1.1 GB) is downloaded from Hugging Face
# to ~/.cache/huggingface. The whole run takes a few minutes on a laptop.

set -euo pipefail
cd "$(dirname "$0")"

PYTHON="${PYTHON:-python3}"
PY=.venv/bin/python

DERIVED=(
  data/vacancies.jsonl
  data/vacancies_meta.jsonl
  data/profiles.jsonl
  data/profiles_meta.jsonl
  runs/smoke/backend_deterministic_v1.jsonl
  runs/backend_deterministic_v1.jsonl
  runs/backend_deterministic_v1_fixtok.jsonl
  runs/backend_deterministic_v1_nosyn.jsonl
  runs/backend_deterministic_v1_noimpl.jsonl
  runs/backend_deterministic_v1_nodict.jsonl
  runs/tfidf.jsonl
  runs/bm25.jsonl
  runs/e5.jsonl
  annotation/pool.csv
  annotation/pool_key.csv
  annotation/sheet_main.csv
  annotation/sheet_second.csv
  runs/sanity_ranks.md
  results/metrics.csv
  results/metrics.md
  results/examples.md
  results/human_check.md
  results/rq3_tokenizer.csv
  results/rq3_tokenizer.md
  results/v1_errors.md
)
# Rebuilt but not compared: it holds the running times of the methods, which change from run to run.
UNCHECKED=(runs/methods_stats.json)

step() { printf '\n==> %s\n' "$*"; }
fail() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }
python_ok() { "$1" -c 'import sys; sys.exit(0 if (3, 10) <= sys.version_info[:2] <= (3, 12) else 1)'; }

step "Checking Node and Python"
command -v node >/dev/null || fail "node not found (Node >= 18 is needed)"
node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 18 ? 0 : 1)' \
  || fail "Node >= 18 is needed, found $(node --version)"
command -v "$PYTHON" >/dev/null || fail "$PYTHON not found; name the interpreter: PYTHON=python3.10 bash reproduce.sh"
python_ok "$PYTHON" || fail "Python 3.10–3.12 is needed, found $("$PYTHON" --version 2>&1); name another one: PYTHON=python3.10 bash reproduce.sh"
echo "node $(node --version), $("$PYTHON" --version 2>&1)"

REF="$(mktemp -d "${TMPDIR:-/tmp}/reproduce-ref.XXXXXX")"
trap 'rm -rf "$REF"' EXIT
step "0. Saving the repository's derived files for the comparison"
no_ref=0
for f in "${DERIVED[@]}"; do
  if [ -f "$f" ]; then
    mkdir -p "$REF/$(dirname "$f")"
    cp "$f" "$REF/$f"
  else
    echo "not in the repository, nothing to compare with: $f"
    no_ref=$((no_ref + 1))
  fi
done
echo "saved: $(( ${#DERIVED[@]} - no_ref )) of ${#DERIVED[@]} files"

step "1. Environment .venv and the packages from requirements.txt"
[ -x "$PY" ] || "$PYTHON" -m venv .venv
python_ok "$PY" || fail ".venv was created with another Python version ($("$PY" --version 2>&1)); delete .venv and run again"
"$PY" -m pip install --quiet --disable-pip-version-check -r requirements.txt
echo "$("$PY" --version 2>&1) in .venv, packages installed"

step "2. Deleting the derived files"
rm -f "${DERIVED[@]}" "${UNCHECKED[@]}"
echo "deleted: ${#DERIVED[@]} + ${#UNCHECKED[@]}"

step "3. Vacancies: data/raw_manual/vacancies.txt → data/vacancies.jsonl, data/vacancies_meta.jsonl"
node prep/build_vacancies.js

step "4. Synthetic profiles (seed in prep/generate_profiles.js) → data/profiles.jsonl, data/profiles_meta.jsonl"
node prep/generate_profiles.js

step "5. v1 baseline and its RQ3 variants: self-test, smoke test, ranking → runs/backend_deterministic_v1*.jsonl"
node harness/selftest.js
node harness/run.js --engine all --data data/fixtures --out runs/smoke
node harness/run.js --engine all
node harness/run.js --engine rq3

step "6. Python methods → runs/tfidf.jsonl, runs/bm25.jsonl, runs/e5.jsonl"
"$PY" methods/run_methods.py

step "7. Pool of pairs for labeling → annotation/pool.csv, pool_key.csv, sheet_main.csv, sheet_second.csv"
node prep/build_pool.js
if [ -f "$REF/annotation/pool.csv" ] && ! cmp -s annotation/pool.csv "$REF/annotation/pool.csv"; then
  fail "annotation/pool.csv differs from the repository version. The labels are tied to the pair_id values of this pool, so no metrics are computed: steps 3–6 did not reproduce."
fi

step "8. Sanity check → runs/sanity_ranks.md"
node harness/sanity_table.js > /dev/null
echo "runs/sanity_ranks.md written"

step "9. Metrics on the LLM labels → results/metrics.csv, results/metrics.md, results/examples.md"
"$PY" analysis/evaluate.py

step "10. Human-check sample: select again and compare with annotation/human_check.csv"
node analysis/select_human_check.js --check || fail "analysis/select_human_check.js does not select the pairs of annotation/human_check.csv"

step "11. Human check of the LLM labels → results/human_check.md"
"$PY" analysis/human_check.py

step "12. RQ3: the fixed tokenizer and the dictionary ablations of v1 → results/rq3_tokenizer.csv, results/rq3_tokenizer.md"
"$PY" analysis/rq3_tokenizer.py

step "13. Error analysis of v1 → results/v1_errors.md"
"$PY" analysis/v1_errors.py

step "14. Comparison with the repository version"
diffs=0
for f in "${DERIVED[@]}"; do
  [ -f "$REF/$f" ] || continue
  if cmp -s "$f" "$REF/$f"; then
    echo "matches   $f"
  else
    echo "DIFFERS   $f"
    diffs=$((diffs + 1))
  fi
done
echo "not compared (running times): ${UNCHECKED[*]}"

[ "$diffs" -eq 0 ] || fail "files with differences: $diffs"
if [ "$no_ref" -gt 0 ]; then
  echo
  echo "Done, but $no_ref file(s) had nothing to compare with (they were not in the repository before the run)."
else
  echo
  echo "Done: all ${#DERIVED[@]} derived files were rebuilt from scratch and match the repository version byte for byte."
fi
