#!/usr/bin/env node
'use strict';

// Self-test of the harness on synthetic data (no files are written).
// Checks that the v1 adapter and the RQ3 variants:
//  - rank ALL profiles, also when the engine's public function cuts the list
//    (v1 returns <= 40 and drops "score <= 5");
//  - reproduce the engine's own output as a prefix (asserted inside adapters);
//  - are deterministic;
//  - do not apply salary / format / verifiedOnly filters;
// that engines/backend_deterministic_v1_fixtok.js is the v1 file with only the
// tokenizer block and the engineVersion string changed, and that its tokenizer
// gives the expected tokens (C#, F#, C++, .NET, ".js" names, hyphens, "1С"); that the dictionary ablations empty their
// dictionaries and v1 keeps its own; and that a modified engine file is refused.
// Usage: node harness/selftest.js

const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { ADAPTERS, VARIANTS } = require('./adapters');
const loader = require('./lib/load_engine');

const ALL_ADAPTERS = ADAPTERS.concat(VARIANTS);

const SKILLS = ['Python', 'Django', 'FastAPI', 'PostgreSQL', 'Kafka', 'RabbitMQ', 'Java', 'Spring', 'React',
  'TypeScript', 'Docker', 'Kubernetes', 'МСФО', '1С', 'Excel', 'аудит', 'SQL', 'Airflow', 'Go', 'Figma'];
const TITLES = ['Backend-разработчик', 'Frontend-разработчик', 'Data engineer', 'DevOps-инженер',
  'Бухгалтер', 'Финансовый аналитик', 'Аудитор', 'Дизайнер', 'Повар', 'Водитель'];
const GRADES = [null, 'junior', 'middle', 'senior', 'lead'];
const FORMATS = [null, 'remote', 'office', 'hybrid', 'remote,hybrid'];

function syntheticProfiles(n) {
  const profiles = [];
  for (let i = 0; i < n; i += 1) {
    const skills = [];
    for (let k = 0; k < 1 + (i % 5); k += 1) skills.push(SKILLS[(i * 7 + k * 3) % SKILLS.length]);
    profiles.push({
      id: 'p' + String(i).padStart(3, '0'),
      title: TITLES[i % TITLES.length],
      grade: GRADES[i % GRADES.length],
      format: FORMATS[i % FORMATS.length],
      salary_rub: i % 3 === 0 ? 900000 : 50000 + i * 1000,
      lomo_level: i % 4,
      skills: Array.from(new Set(skills)),
      experience: [{ company: 'Компания ' + i, role: TITLES[i % TITLES.length], start_year: 2018 + (i % 7), end_year: i % 2 ? null : 2025, description: '' }],
      education: i % 3 ? [{ university: 'ВШЭ', program: 'Экономика', degree: 'bachelor' }] : [],
      summary: '',
    });
  }
  return profiles;
}

const VACANCIES = [
  // Budget 100k in text + office: salary and format filters would bite if on.
  { id: 'sv-it', title: 'Python', domain: 'it', text: 'Ищем middle Python-разработчика: Django, PostgreSQL, Kafka. Офис, зарплата до 100к', source_url: null },
  { id: 'sv-fin', title: 'МСФО', domain: 'finance', text: 'Senior бухгалтер, МСФО, 1С, аудит, Excel, бюджет 150000', source_url: null },
  // Almost no overlap with any profile: most scores fall to <= 5 and get cut.
  { id: 'sv-none', title: 'Повар', domain: 'it', text: 'Нужен повар на кухню ресторана, ночные смены', source_url: null },
];

function checkRanking(adapter, vacancy, profiles, result) {
  const label = `${adapter.name}/${vacancy.id}`;
  assert.equal(result.ranked.length, profiles.length, `${label}: must rank all profiles`);
  assert.deepEqual(result.ranked.map((r) => r.rank), profiles.map((_, i) => i + 1), `${label}: ranks 1..N`);
  assert.deepEqual(new Set(result.ranked.map((r) => r.profile_id)), new Set(profiles.map((p) => p.id)), `${label}: every profile once`);
  result.ranked.forEach((r) => assert.ok(Number.isInteger(r.score) && r.score >= 0 && r.score <= 99, `${label}: score range`));
}

function main() {
  const profiles = syntheticProfiles(150);
  const cut = {};
  ALL_ADAPTERS.forEach((adapter) => {
    cut[adapter.name] = [];
    VACANCIES.forEach((vacancy) => {
      const first = adapter.rank(vacancy, profiles);
      const second = adapter.rank(vacancy, profiles);
      checkRanking(adapter, vacancy, profiles, first);
      assert.deepEqual(second, first, `${adapter.name}/${vacancy.id}: deterministic`);
      assert.ok(first.engine_returned <= 40, `${adapter.name}/${vacancy.id}: the engine returns at most 40`);
      cut[adapter.name].push(`${vacancy.id}: engine ${first.engine_returned}/${profiles.length}`);
    });
  });

  // The tail logic must actually be exercised.
  ALL_ADAPTERS.forEach((adapter) => {
    assert.ok(cut[adapter.name].some((line) => !line.endsWith(`${profiles.length}/${profiles.length}`)),
      `${adapter.name}: no vacancy exercised the tail`);
  });

  checkFixtokFile();
  checkFixtokTokenizer();
  checkAblations();

  // A modified engine must be refused.
  ['backend_deterministic_v1.js', 'backend_deterministic_v1_fixtok.js'].forEach((file) => {
    const original = loader.EXPECTED_SHA256[file];
    loader.EXPECTED_SHA256[file] = '0'.repeat(64);
    assert.throws(() => loader.loadEngine(file, { stubs: {}, expose: [] }), /differs from the version recorded/);
    loader.EXPECTED_SHA256[file] = original;
  });

  Object.keys(cut).forEach((name) => process.stdout.write(`${name}: ${cut[name].join('; ')}\n`));
  process.stdout.write('selftest: OK\n');
}

// v1-fixtok = v1 with the tokenizer block and the engineVersion string changed, nothing else.
function checkFixtokFile() {
  const read = (file) => fs.readFileSync(path.join(loader.ENGINES_DIR, file), 'utf8');
  const v1 = read('backend_deterministic_v1.js');
  const fixtok = read('backend_deterministic_v1_fixtok.js');
  const block = fixtok.match(/\/\/ ---- v1-fixtok: begin[\s\S]*?\/\/ ---- v1-fixtok: end[^\n]*/);
  const v1Tokenize = v1.match(/function tokenize\(text\) \{[\s\S]*?\n\}/);
  assert.ok(block && v1Tokenize, 'v1-fixtok: cannot find the tokenizer blocks');
  const restored = fixtok.replace(block[0], () => v1Tokenize[0])
    .replace("engineVersion: 'backend-deterministic-v1-fixtok',", "engineVersion: 'backend-deterministic-v1',");
  assert.equal(restored, v1, 'v1-fixtok differs from v1 outside the tokenizer block and the engineVersion string');
  process.stdout.write('v1-fixtok: same text as v1 outside the tokenizer block and engineVersion\n');
}

function checkFixtokTokenizer() {
  const { api } = loader.loadEngine('backend_deterministic_v1_fixtok.js', { stubs: {}, expose: [] });
  const cases = [
    ['C# и F#', ['csharp', 'fsharp']],
    ['С# (Cyrillic С), C++ и .NET 8', ['csharp', 'cyrillic', 'cpp', 'dotnet']],
    ['C#/.NET-разработчик', ['csharp', 'dotnet', 'разработчик']],
    ['Node.js, node.js, NodeJS', ['nodejs', 'nodejs', 'nodejs']],
    ['Vue.js, VueJS, Next.js, NextJS', ['vue', 'vue', 'nextjs', 'nextjs']],
    ['Python-разработчик', ['python', 'разработчик']],
    ['React-разработчик', ['react', 'разработчик']],
    ['1С:Бухгалтерия, 1С-программист, 1C', ['1c', 'бухгалтер', '1c', 'программист', '1c']],
  ];
  cases.forEach(([text, expected]) => assert.deepEqual(api.tokenize(text), expected, `v1-fixtok tokenize(${JSON.stringify(text)})`));
  process.stdout.write(`v1-fixtok tokenizer: ${cases.length} cases OK\n`);
}

function checkAblations() {
  const internals = (name) => ALL_ADAPTERS.find((a) => a.name === name).load().internals;
  const size = (o) => Object.keys(o).length;
  const v1 = internals('backend_deterministic_v1');
  assert.ok(size(v1.SYNONYMS) > 0 && size(v1.IMPLIED) > 0, 'v1 must keep its dictionaries');
  const expected = {
    backend_deterministic_v1_nosyn: [0, size(v1.IMPLIED)],
    backend_deterministic_v1_noimpl: [size(v1.SYNONYMS), 0],
    backend_deterministic_v1_nodict: [0, 0],
  };
  Object.entries(expected).forEach(([name, [syn, impl]]) => {
    const I = internals(name);
    assert.deepEqual([size(I.SYNONYMS), size(I.IMPLIED)], [syn, impl], `${name}: dictionary sizes`);
  });
  process.stdout.write('dictionary ablations: SYNONYMS / IMPLIED emptied as expected, v1 unchanged\n');
}

main();
