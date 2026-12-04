#!/usr/bin/env node
'use strict';

// Usage: node prep/build_pool.js        (npm run build:pool)
//
// Builds the pool of (vacancy, profile) pairs for blind relevance labeling:
//   for every vacancy, the union of the top-10 of backend_deterministic_v1,
//   bm25 and e5 (runs/<name>.jsonl), plus every "strong", "near" and
//   "paraphrase" profile of that vacancy (data/profiles_meta.jsonl) that the
//   union does not contain yet.
// Writes
//   annotation/pool.csv          what the annotator sees: no method, place or intent
//   annotation/pool_key.csv      how every pair got into the pool (not for annotators)
//   annotation/sheet_main.csv    the same pairs for Google Sheets: pair_id,
//                                vacancy, profile, score; the full vacancy text
//                                only in the first row of each vacancy
//   annotation/sheet_second.csv  the same format for a second annotator: 6
//                                random vacancies (3 IT, 3 finance), ~100 pairs
// The vacancy and profile texts stay in Russian, as the annotators saw them
// (field labels such as "Должность:" ("Job title:") included).
// pair_id values are random; vacancies and the profiles inside a vacancy are in
// a random order. The seed is fixed. All CSV files are UTF-8 with BOM, line
// breaks inside cells are kept.

const SEED = 20261119;

const fs = require('fs');
const path = require('path');
const { readJsonl } = require('../harness/lib/jsonl');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'annotation');
const TOP = 10;
const METHODS = ['backend_deterministic_v1', 'bm25', 'e5'];
const INTENT_TYPES = ['strong', 'near', 'paraphrase'];
const DEGREES = { bachelor: 'бакалавриат', master: 'магистратура', specialist: 'специалитет', phd: 'аспирантура', other: 'другое' };
const SECOND = { it: 3, finance: 3, minPairs: 90, maxPairs: 110 };

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffler(key) {
  let h = 2166136261;
  for (const ch of `${SEED}:${key}`) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  const next = mulberry32(h >>> 0);
  return (list) => {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i -= 1) {
      const j = Math.floor(next() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
}

// What the annotator reads: title, grade, skills, jobs with years, education, summary.
function readableProfile(p) {
  const lines = [`Должность: ${p.title}`, `Грейд: ${p.grade || 'не указан'}`, `Навыки: ${p.skills.length ? p.skills.join(', ') : 'не указаны'}`, 'Опыт:'];
  if (!p.experience.length) lines.push('— не указан');
  p.experience.forEach((e) => {
    const period = `${e.start_year === null ? '?' : e.start_year}–${e.end_year === null ? 'н.в.' : e.end_year}`;
    lines.push(`— ${period}: ${e.role}, ${e.company}${e.description ? `. ${e.description}` : ''}`);
  });
  const edu = p.education.map((e) => `${e.university}, ${e.program}${e.degree ? ` (${DEGREES[e.degree] || e.degree})` : ''}`);
  lines.push(`Образование: ${edu.length ? edu.join('; ') : 'не указано'}`);
  lines.push(`О себе: ${p.summary || 'не указано'}`);
  return lines.join('\n');
}

function csvField(value) {
  const s = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function writeCsv(file, header, rows) {
  const body = [header, ...rows].map((r) => r.map(csvField).join(',')).join('\r\n');
  fs.writeFileSync(file, `﻿${body}\r\n`); // UTF-8 with BOM: Excel and Google Sheets read Cyrillic correctly
}

function main() {
  const read = (file) => readJsonl(path.join(ROOT, file)).map((r) => r.value);
  const vacancies = read('data/vacancies.jsonl');
  const profiles = Object.fromEntries(read('data/profiles.jsonl').map((p) => [p.id, p]));
  const meta = read('data/profiles_meta.jsonl');
  const runs = Object.fromEntries(METHODS.map((m) => {
    const file = path.join('runs', `${m}.jsonl`);
    if (!fs.existsSync(path.join(ROOT, file))) throw new Error(`missing ${file}; run the method first`);
    return [m, Object.fromEntries(read(file).map((r) => [r.vacancy_id, r]))];
  }));

  const pairs = [];
  const sizes = [];
  vacancies.forEach((v) => {
    const place = {};
    METHODS.forEach((m) => {
      const rec = runs[m][v.id];
      if (!rec || rec.ranked.length !== Object.keys(profiles).length) throw new Error(`${m}: no full ranking for ${v.id}`);
      place[m] = Object.fromEntries(rec.ranked.map((r) => [r.profile_id, r.rank]));
    });
    const sources = new Map();
    METHODS.forEach((m) => runs[m][v.id].ranked.slice(0, TOP).forEach((r) => {
      if (!sources.has(r.profile_id)) sources.set(r.profile_id, []);
      sources.get(r.profile_id).push(m);
    }));
    const fromMethods = sources.size;
    meta.filter((m) => m.target_vacancy === v.id && INTENT_TYPES.includes(m.type)).forEach((m) => {
      if (!sources.has(m.id)) sources.set(m.id, ['intent']);
    });
    sizes.push({ id: v.id, fromMethods, added: sources.size - fromMethods, total: sources.size });
    sources.forEach((src, profileId) => pairs.push({
      vacancy: v, profileId, sources: src, ranks: METHODS.map((m) => place[m][profileId]),
    }));
  });

  // random pair ids, then random order of vacancies and of profiles inside each
  shuffler('pair-ids')(pairs).forEach((pair, i) => { pair.pairId = `a${String(i + 1).padStart(4, '0')}`; });
  const ordered = [];
  shuffler('vacancy-order')(vacancies).forEach((v) => {
    ordered.push(...shuffler(`profiles:${v.id}`)(pairs.filter((p) => p.vacancy.id === v.id)));
  });

  fs.mkdirSync(OUT_DIR, { recursive: true });
  writeCsv(path.join(OUT_DIR, 'pool.csv'),
    ['pair_id', 'vacancy_id', 'vacancy_title', 'vacancy_text', 'profile_id', 'profile_text', 'score'],
    ordered.map((p) => [p.pairId, p.vacancy.id, p.vacancy.title, p.vacancy.text, p.profileId, readableProfile(profiles[p.profileId]), '']));
  writeCsv(path.join(OUT_DIR, 'pool_key.csv'),
    ['pair_id', 'vacancy_id', 'profile_id', 'sources', ...METHODS.map((m) => `rank_${m}`)],
    ordered.map((p) => [p.pairId, p.vacancy.id, p.profileId, p.sources.join('|'), ...p.ranks]));

  // Google Sheets files: the vacancy text once per group, a short label below.
  const label = (v) => `${v.id}: ${v.title}`;
  const fullVacancy = (v) => {
    const body = v.text.startsWith(`${v.title}\n`) ? v.text.slice(v.title.length + 1) : v.text;
    return `${label(v)}\n\n${body}`;
  };
  const sheetRows = (pairs) => pairs.map((p, i) => [
    p.pairId,
    i === 0 || pairs[i - 1].vacancy.id !== p.vacancy.id ? fullVacancy(p.vacancy) : label(p.vacancy),
    readableProfile(profiles[p.profileId]),
    '',
  ]);
  const sheetHeader = ['pair_id', 'vacancy', 'profile', 'score'];
  writeCsv(path.join(OUT_DIR, 'sheet_main.csv'), sheetHeader, sheetRows(ordered));

  // Second annotator: 3 IT and 3 finance vacancies drawn with the seed; the
  // draw is repeated (next key) until the pairs total ~100.
  const pairsOf = (id) => sizes.find((s) => s.id === id).total;
  let second = null;
  let draw = 0;
  for (; draw < 100 && !second; draw += 1) {
    const take = (domain, n) => shuffler(`second-annotator:${domain}:${draw}`)(vacancies.filter((v) => v.domain === domain)).slice(0, n).map((v) => v.id);
    const ids = [...take('it', SECOND.it), ...take('finance', SECOND.finance)];
    const total = ids.reduce((s, id) => s + pairsOf(id), 0);
    if (total >= SECOND.minPairs && total <= SECOND.maxPairs) second = { ids, total, draw };
  }
  if (!second) throw new Error('no draw of 6 vacancies gives 90..110 pairs');
  const secondPairs = ordered.filter((p) => second.ids.includes(p.vacancy.id));
  writeCsv(path.join(OUT_DIR, 'sheet_second.csv'), sheetHeader, sheetRows(secondPairs));

  process.stdout.write('vacancy  from top-10 union  added by intent  pool\n');
  sizes.forEach((s) => process.stdout.write(`${s.id}      ${String(s.fromMethods).padStart(5)}  ${String(s.added).padStart(15)}  ${String(s.total).padStart(5)}\n`));
  const total = sizes.reduce((sum, s) => sum + s.total, 0);
  process.stdout.write(`total pairs: ${total} (from methods ${sizes.reduce((s, x) => s + x.fromMethods, 0)}, added ${sizes.reduce((s, x) => s + x.added, 0)}); ` +
    `wrote annotation/pool.csv and annotation/pool_key.csv\n`);
  const order = ordered.map((p) => p.vacancy.id).filter((id, i, a) => a.indexOf(id) === i);
  const describe = (id) => `${id} (${vacancies.find((v) => v.id === id).domain}, ${pairsOf(id)} pairs)`;
  process.stdout.write(`sheet_main.csv: ${ordered.length} rows; sheet_second.csv: ${secondPairs.length} rows, ` +
    `vacancies ${order.filter((id) => second.ids.includes(id)).map(describe).join(', ')} (draw ${second.draw})\n`);
}

try {
  main();
} catch (error) {
  process.stderr.write(`error: ${error.message}\n`);
  process.exit(1);
}
