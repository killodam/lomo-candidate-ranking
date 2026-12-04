#!/usr/bin/env bash
# Воспроизводит с нуля все производные файлы, включая results/metrics.csv,
# и сверяет их с версией в репозитории.
#
# Входные данные (скрипт их не меняет):
#   data/raw_manual/vacancies.txt         вакансии hh.ru, скопированные вручную
#   prep/                                 сборка вакансий и генератор профилей (сид в начале файлов)
#   engines/backend_deterministic_v1.js   бейзлайн v1, проверяется по SHA-256
#   annotation/llm_labels.csv             оценки релевантности (разметка LLM)
#   annotation/llm_labels_rerun.csv       повторная разметка 109 пар (для согласия)
#
# Порядок:
#   0. сохраняет копии производных файлов из репозитория во временную папку;
#   1. создаёт .venv и ставит зависимости из requirements.txt;
#   2. удаляет производные файлы;
#   3–9. пересобирает их по порядку;
#   10. сравнивает новые файлы с сохранёнными копиями байт в байт.
# Код выхода 0 — всё совпало; 1 — расхождение или ошибка.
#
# Нужны Node >= 18 и Python 3.10–3.12 (проверено на Node 24.14.1 и Python 3.10.11).
# Другой интерпретатор Python: PYTHON=python3.10 bash reproduce.sh
# Модель e5 (около 1,1 ГБ) при первом запуске скачивается с Hugging Face
# в ~/.cache/huggingface. Весь прогон на ноутбуке занимает несколько минут.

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
)
# Пересобирается, но не сверяется: в нём время работы методов, оно меняется от запуска к запуску.
UNCHECKED=(runs/methods_stats.json)

step() { printf '\n==> %s\n' "$*"; }
fail() { printf '\nОШИБКА: %s\n' "$*" >&2; exit 1; }
python_ok() { "$1" -c 'import sys; sys.exit(0 if (3, 10) <= sys.version_info[:2] <= (3, 12) else 1)'; }

step "Проверка Node и Python"
command -v node >/dev/null || fail "не найден node (нужен Node >= 18)"
node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 18 ? 0 : 1)' \
  || fail "нужен Node >= 18, сейчас $(node --version)"
command -v "$PYTHON" >/dev/null || fail "не найден $PYTHON; укажите интерпретатор: PYTHON=python3.10 bash reproduce.sh"
python_ok "$PYTHON" || fail "нужен Python 3.10–3.12, сейчас $("$PYTHON" --version 2>&1); укажите другой: PYTHON=python3.10 bash reproduce.sh"
echo "node $(node --version), $("$PYTHON" --version 2>&1)"

REF="$(mktemp -d "${TMPDIR:-/tmp}/reproduce-ref.XXXXXX")"
trap 'rm -rf "$REF"' EXIT
step "0. Копии производных файлов из репозитория для сверки"
no_ref=0
for f in "${DERIVED[@]}"; do
  if [ -f "$f" ]; then
    mkdir -p "$REF/$(dirname "$f")"
    cp "$f" "$REF/$f"
  else
    echo "нет в репозитории, сверять не с чем: $f"
    no_ref=$((no_ref + 1))
  fi
done
echo "сохранено файлов: $(( ${#DERIVED[@]} - no_ref )) из ${#DERIVED[@]}"

step "1. Окружение .venv и зависимости из requirements.txt"
[ -x "$PY" ] || "$PYTHON" -m venv .venv
python_ok "$PY" || fail ".venv создан другой версией Python ($("$PY" --version 2>&1)); удалите .venv и запустите снова"
"$PY" -m pip install --quiet --disable-pip-version-check -r requirements.txt
echo "$("$PY" --version 2>&1) в .venv, зависимости установлены"

step "2. Удаление производных файлов"
rm -f "${DERIVED[@]}" "${UNCHECKED[@]}"
echo "удалено: ${#DERIVED[@]} + ${#UNCHECKED[@]}"

step "3. Вакансии: data/raw_manual/vacancies.txt → data/vacancies.jsonl, data/vacancies_meta.jsonl"
node prep/build_vacancies.js

step "4. Синтетические профили (сид в prep/generate_profiles.js) → data/profiles.jsonl, data/profiles_meta.jsonl"
node prep/generate_profiles.js

step "5. Бейзлайн v1: самопроверка, смоук-тест, ранжирование → runs/backend_deterministic_v1.jsonl"
node harness/selftest.js
node harness/run.js --engine all --data data/fixtures --out runs/smoke
node harness/run.js --engine all

step "6. Python-методы → runs/tfidf.jsonl, runs/bm25.jsonl, runs/e5.jsonl"
"$PY" methods/run_methods.py

step "7. Пул пар для разметки → annotation/pool.csv, pool_key.csv, sheet_main.csv, sheet_second.csv"
node prep/build_pool.js
if [ -f "$REF/annotation/pool.csv" ] && ! cmp -s annotation/pool.csv "$REF/annotation/pool.csv"; then
  fail "annotation/pool.csv отличается от версии в репозитории. Оценки LLM привязаны к pair_id этого пула, поэтому метрики не считаются: не воспроизвелись шаги 3–6."
fi

step "8. Проверка здравого смысла → runs/sanity_ranks.md"
node harness/sanity_table.js > /dev/null
echo "runs/sanity_ranks.md записан"

step "9. Метрики по оценкам LLM → results/metrics.csv, results/metrics.md, results/examples.md"
"$PY" analysis/evaluate.py

step "10. Сверка с версией в репозитории"
diffs=0
for f in "${DERIVED[@]}"; do
  [ -f "$REF/$f" ] || continue
  if cmp -s "$f" "$REF/$f"; then
    echo "совпадает   $f"
  else
    echo "ОТЛИЧАЕТСЯ  $f"
    diffs=$((diffs + 1))
  fi
done
echo "не сверяется (время работы): ${UNCHECKED[*]}"

[ "$diffs" -eq 0 ] || fail "файлов с расхождениями: $diffs"
if [ "$no_ref" -gt 0 ]; then
  echo
  echo "Готово, но $no_ref файл(ов) не с чем было сверить (их не было в репозитории до запуска)."
else
  echo
  echo "Готово: все ${#DERIVED[@]} производных файлов пересобраны с нуля и совпадают с версией в репозитории байт в байт."
fi
