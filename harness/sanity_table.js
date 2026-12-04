#!/usr/bin/env node
'use strict';

// Sanity check of the synthetic pool (not a quality metric): where do the
// profiles generated FOR a vacancy end up in each engine's ranking?
// Uses the generation intent from data/profiles_meta.jsonl, not relevance labels.
//
// Usage: node harness/sanity_table.js [--runs runs] [--out runs/sanity_ranks.md]
// Prints Markdown and writes the same text to --out.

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
const runsDir = path.resolve(ROOT, arg('--runs', 'runs'));
const outFile = path.resolve(ROOT, arg('--out', 'runs/sanity_ranks.md'));
const LOW_PLACE = 20;

const read = (file) => readJsonl(path.join(ROOT, file)).map((r) => r.value);
const vacancies = read('data/vacancies.jsonl');
const vacMeta = Object.fromEntries(read('data/vacancies_meta.jsonl').map((m) => [m.id, m]));
const profMeta = read('data/profiles_meta.jsonl');
const ofType = (type, vacancyId) => profMeta.filter((m) => m.type === type && (vacancyId === undefined || m.target_vacancy === vacancyId)).map((m) => m.id);
const background = ofType('background');

const mean = (list) => list.reduce((s, x) => s + x, 0) / list.length;
const fmt = (x) => x.toFixed(1);

const lines = [];
const out = (text = '') => lines.push(text);
out(`# Sanity check: mean ranks of profiles by generation intent`);
out();
out(`This is not a quality metric: the profile type is the generator's intent (data/profiles_meta.jsonl), not a relevance label. ` +
  `Rank 1 is the best, out of ${profMeta.length} profiles. "Strong", "near" and "adjacent" are the profiles generated for this vacancy ` +
  `(3, 2 and 2); "paraphrase" is a strong candidate who does not name the required skills the way the vacancy does; ` +
  `"lexical trap" (lexical_trap) is another role with many words shared with the vacancy but without the key competence (1 each); ` +
  `"background" is all ${background.length} background profiles. Vacancy categories are quoted from the data, partly in Russian.`);

ADAPTERS.forEach((adapter) => {
  const file = path.join(runsDir, `${adapter.name}.jsonl`);
  if (!fs.existsSync(file)) throw new Error(`missing ${path.relative(ROOT, file)}; run harness/run.js --engine all first`);
  const records = Object.fromEntries(readJsonl(file).map((r) => [r.value.vacancy_id, r.value]));
  out();
  out(`## ${adapter.name}`);
  out();
  out('| Vacancy | Category | Grade | Strong | Near | Paraphrase | Lexical trap | Adjacent | Background |');
  out('|---|---|---|---:|---:|---:|---:|---:|---:|');
  const rows = vacancies.map((v) => {
    const record = records[v.id];
    if (!record) throw new Error(`${adapter.name}: no ranking for ${v.id}`);
    const place = Object.fromEntries(record.ranked.map((r) => [r.profile_id, r.rank]));
    const avg = (ids) => mean(ids.map((id) => place[id]));
    const row = {
      id: v.id, category: vacMeta[v.id].category, grade: vacMeta[v.id].grade,
      strong: avg(ofType('strong', v.id)), near: avg(ofType('near', v.id)),
      paraphrase: avg(ofType('paraphrase', v.id)), trap: avg(ofType('lexical_trap', v.id)),
      adjacent: avg(ofType('adjacent', v.id)), background: avg(background),
    };
    out(`| ${row.id} | ${row.category} | ${row.grade} | ${fmt(row.strong)} | ${fmt(row.near)} | ${fmt(row.paraphrase)} | ${fmt(row.trap)} | ${fmt(row.adjacent)} | ${fmt(row.background)} |`);
    return row;
  });
  const col = (key) => `**${fmt(mean(rows.map((r) => r[key])))}**`;
  out(`| **all** | | | ${['strong', 'near', 'paraphrase', 'trap', 'adjacent', 'background'].map(col).join(' | ')} |`);
  const low = rows.filter((r) => r.strong > LOW_PLACE).sort((a, b) => b.strong - a.strong);
  out();
  out(`Vacancies where the strong profiles rank below ${LOW_PLACE} on average: ${low.length}` +
    `${low.length > 5 ? ', the 5 worst shown' : ''}${low.length ? ':' : '.'}`);
  low.slice(0, 5).forEach((r) => out(`- ${r.id} (${r.category}, ${r.grade}): mean rank ${fmt(r.strong)}`));
});

const text = lines.join('\n') + '\n';
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, text);
process.stdout.write(text);
