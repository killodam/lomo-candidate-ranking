#!/usr/bin/env node
'use strict';

// Prints the smoke-test table (Markdown) from runs/smoke/*.jsonl.
// Usage: node harness/smoke_table.js [--data data/fixtures] [--runs runs/smoke]

const fs = require('fs');
const path = require('path');
const { readJsonl } = require('./lib/jsonl');
const { ADAPTERS } = require('./adapters');

const ROOT = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
function arg(name, fallback) {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
}
const dataDir = path.resolve(ROOT, arg('--data', 'data/fixtures'));
const runsDir = path.resolve(ROOT, arg('--runs', 'runs/smoke'));

const profiles = readJsonl(path.join(dataDir, 'profiles.jsonl')).map((r) => r.value);
const vacancies = readJsonl(path.join(dataDir, 'vacancies.jsonl')).map((r) => r.value);
const runs = ADAPTERS.map((adapter) => {
  const file = path.join(runsDir, `${adapter.name}.jsonl`);
  if (!fs.existsSync(file)) throw new Error(`missing ${path.relative(ROOT, file)}; run harness/run.js first`);
  return { name: adapter.name, records: readJsonl(file).map((r) => r.value) };
});

vacancies.forEach((vacancy) => {
  process.stdout.write(`Vacancy ${vacancy.id}: ${vacancy.title}\n\n`);
  const header = ['Profile', 'Title'].concat(...runs.map((r) => [`${r.name} score`, `${r.name} rank`]));
  process.stdout.write('| ' + header.join(' | ') + ' |\n');
  process.stdout.write('|' + header.map(() => '---').join('|') + '|\n');
  profiles.forEach((profile) => {
    const cells = [profile.id, profile.title];
    runs.forEach((run) => {
      const record = run.records.find((r) => r.vacancy_id === vacancy.id);
      const item = record.ranked.find((r) => r.profile_id === profile.id);
      cells.push(String(item.score), String(item.rank));
    });
    process.stdout.write('| ' + cells.join(' | ') + ' |\n');
  });
  const returned = runs.map((run) => {
    const record = run.records.find((r) => r.vacancy_id === vacancy.id);
    return `${run.name}: ${record.engine_returned}`;
  });
  process.stdout.write(`\nReturned by the engine's own function (before the harness completes the tail): ${returned.join(', ')}\n\n`);
});
