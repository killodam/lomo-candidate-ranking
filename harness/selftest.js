#!/usr/bin/env node
'use strict';

// Self-test of the harness on synthetic data (no files are written).
// Checks that the v1 adapter:
//  - ranks ALL profiles, also when the engine's public function cuts the list
//    (v1 returns <= 40 and drops "score <= 5");
//  - reproduces the engine's own output as a prefix (asserted inside adapters);
//  - is deterministic;
//  - does not apply salary / format / verifiedOnly filters;
// and that a modified engine file is refused.
// Usage: node harness/selftest.js

const assert = require('assert/strict');
const { ADAPTERS } = require('./adapters');
const loader = require('./lib/load_engine');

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
  ADAPTERS.forEach((adapter) => {
    cut[adapter.name] = [];
    VACANCIES.forEach((vacancy) => {
      const first = adapter.rank(vacancy, profiles);
      const second = adapter.rank(vacancy, profiles);
      checkRanking(adapter, vacancy, profiles, first);
      assert.deepEqual(second, first, `${adapter.name}/${vacancy.id}: deterministic`);
      if (adapter.name === 'backend_deterministic_v1') assert.ok(first.engine_returned <= 40);
      cut[adapter.name].push(`${vacancy.id}: engine ${first.engine_returned}/${profiles.length}`);
    });
  });

  // The tail logic must actually be exercised.
  ADAPTERS.forEach((adapter) => {
    assert.ok(cut[adapter.name].some((line) => !line.endsWith(`${profiles.length}/${profiles.length}`)),
      `${adapter.name}: no vacancy exercised the tail`);
  });

  // A modified engine must be refused.
  const ENGINE_FILE = 'backend_deterministic_v1.js';
  const original = loader.EXPECTED_SHA256[ENGINE_FILE];
  loader.EXPECTED_SHA256[ENGINE_FILE] = '0'.repeat(64);
  assert.throws(() => loader.loadEngine(ENGINE_FILE, { stubs: {}, expose: [] }), /differs from the version recorded/);
  loader.EXPECTED_SHA256[ENGINE_FILE] = original;

  Object.keys(cut).forEach((name) => process.stdout.write(`${name}: ${cut[name].join('; ')}\n`));
  process.stdout.write('selftest: OK\n');
}

main();
