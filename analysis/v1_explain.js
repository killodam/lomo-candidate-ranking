#!/usr/bin/env node
'use strict';

// Explains backend-deterministic-v1 scores token by token, using the engine's
// own functions (loaded through the harness loader, file unchanged and
// SHA-256 checked).
//
// Usage: echo '[{"vacancy_id":"v01","profile_id":"p001"}]' | node analysis/v1_explain.js
// Output (stdout): JSON list, one item per input pair:
//   { vacancy_id, profile_id, cosine, grade_multiplier, tokens: [{token, display, share}] }
// share = the token's part of the cosine similarity between the vacancy and
// the profile TF vectors (all shares add up to 1). Tokens are sorted by share.

const fs = require('fs');
const path = require('path');
const { loadEngine } = require('../harness/lib/load_engine');
const { toLomoRow, vacancyQuery } = require('../harness/lib/lomo_row');
const { HARD_FILTERS_OFF } = require('../harness/adapters/common');
const { SCORING_INTERNALS, buildContext } = require('../harness/adapters/v1_scoring');
const { readJsonl } = require('../harness/lib/jsonl');

const ROOT = path.resolve(__dirname, '..');
const { internals: I } = loadEngine('backend_deterministic_v1.js', {
  stubs: {},
  expose: [...SCORING_INTERNALS, 'candidateText', 'cosineSimilarity', 'gradeMultiplier', 'displayToken'],
});

const vacancies = Object.fromEntries(readJsonl(path.join(ROOT, 'data/vacancies.jsonl')).map((r) => [r.value.id, r.value]));
const profiles = Object.fromEntries(readJsonl(path.join(ROOT, 'data/profiles.jsonl')).map((r) => [r.value.id, r.value]));
const requests = JSON.parse(fs.readFileSync(0, 'utf8'));

const out = requests.map(({ vacancy_id: vid, profile_id: pid }) => {
  const jobText = vacancyQuery(vacancies[vid]);
  const options = Object.assign({}, HARD_FILTERS_OFF, { maxResults: 40 });
  const context = buildContext(I, jobText, options, I.extractMaxSalary(String(jobText || '').trim()));
  const candidate = I.normalizeCandidate(toLomoRow(profiles[pid]));
  const candTf = I.weightedTfFromMap(I.expandImplied(I.tokenize(I.candidateText(candidate))));
  const norm = (tf) => Math.sqrt(Object.values(tf).reduce((s, x) => s + x * x, 0));
  const denom = norm(context.jobTf) * norm(candTf);
  const parts = Object.keys(context.jobTf).filter((t) => candTf[t])
    .map((t) => ({ token: t, display: I.displayToken(t), value: (context.jobTf[t] * candTf[t]) / denom }));
  const cosine = parts.reduce((s, p) => s + p.value, 0);
  const engineCosine = I.cosineSimilarity(context.jobTf, candTf);
  if (Math.abs(cosine - engineCosine) > 1e-9) throw new Error(`${vid}/${pid}: token shares do not add up to the engine cosine`);
  parts.sort((a, b) => b.value - a.value);
  return {
    vacancy_id: vid,
    profile_id: pid,
    cosine: engineCosine,
    grade_multiplier: I.gradeMultiplier(context.grade, candidate.grade),
    tokens: parts.map((p) => ({ token: p.token, display: p.display, share: cosine > 0 ? p.value / cosine : 0 })),
  };
});
process.stdout.write(JSON.stringify(out));
