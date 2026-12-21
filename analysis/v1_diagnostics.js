#!/usr/bin/env node
'use strict';

// Diagnostics for the error analysis of v1 (analysis/v1_errors.py).
// Uses the engine functions of engines/backend_deterministic_v1.js and
// engines/backend_deterministic_v1_fixtok.js (both loaded through the harness
// loader, SHA-256 checked, files unchanged).
//
// Usage: echo '{"pairs":[{"vacancy_id":"v05","profile_id":"p090"}]}' | node analysis/v1_diagnostics.js
// Output (stdout), JSON:
// - idf_rankings: {vacancy_id: [profile ids]}: the full ranking of a
//   counterfactual "v1 with IDF". Its only change against v1: every token
//   weight in both vectors is multiplied by idf(t) = ln((1 + N) / (1 + df(t))) + 1,
//   where df(t) is the number of the N = 360 profiles whose v1 token map
//   (text tokens and implied tokens) has t. The rest of the score is the v1
//   formula (grade multiplier, domain, verification and activity bonuses).
//   The script first checks that the same code with idf = 1 gives exactly the
//   engine's own rawScore for every pair.
// - token_changes: {vacancies: {id: change}, profiles: {id: change}} for the
//   vacancy texts and the v1 candidate texts of the profiles. change =
//   {added, removed, hyphen, tech}: the tokens that the fixed tokenizer adds or
//   removes against the v1 tokenizer; hyphen = the v1 tokens have a token with
//   a hyphen; tech = the two tokenizers differ even after every hyphen in the
//   text is replaced with a space (C#, F#, C++, .NET, "<name>.js" or "1С"
//   with a Cyrillic "С");
//   tech_added = the tokens that this part of the fix adds.
// - pairs: for each requested pair and for each engine ("v1", "fixtok"):
//   cosine, grade multiplier, domain bonus, and the shared tokens with
//   share = the token's part of the cosine (shares add up to 1),
//   df = share of the 360 profiles that have the token (v1 token maps),
//   implied = the token is only implied on the vacancy or the profile side
//   (weight 0.6), synonym = the token comes from the SYNONYMS dictionary on
//   one side (it is missing when SYNONYMS is empty).
// - profile_tokens: for each requested pair, the v1 and fixtok token lists of
//   the profile text (for showing what the tokenizer changes).
// - texts: for each string in request.texts, its v1 and fixtok tokens.
// - vacancy_domains: {vacancy_id: {v1, fixtok}}: the domains that the engine's
//   detectDomains finds in the vacancy tokens, with the number of tokens of the
//   vacancy that are in the domain's CLUSTERS list. Profiles get the domain
//   bonus only for these domains.

const fs = require('fs');
const path = require('path');
const { loadEngine } = require('../harness/lib/load_engine');
const { toLomoRow, vacancyQuery } = require('../harness/lib/lomo_row');
const { HARD_FILTERS_OFF } = require('../harness/adapters/common');
const { SCORING_INTERNALS, buildContext } = require('../harness/adapters/v1_scoring');
const { DICTIONARIES } = require('../harness/adapters/v1_family');
const { readJsonl } = require('../harness/lib/jsonl');

const ROOT = path.resolve(__dirname, '..');
const EXPOSE = SCORING_INTERNALS.concat(DICTIONARIES, ['candidateText', 'cosineSimilarity', 'gradeMultiplier', 'displayToken']);
const load = (file) => loadEngine(file, { stubs: {}, expose: EXPOSE }).internals;
const ENGINES = { v1: load('backend_deterministic_v1.js'), fixtok: load('backend_deterministic_v1_fixtok.js') };
const NOSYN = load('backend_deterministic_v1.js');
Object.keys(NOSYN.SYNONYMS).forEach((k) => { delete NOSYN.SYNONYMS[k]; });

const vacancies = readJsonl(path.join(ROOT, 'data/vacancies.jsonl')).map((r) => r.value);
const profiles = readJsonl(path.join(ROOT, 'data/profiles.jsonl')).map((r) => r.value);
const rows = profiles.map(toLomoRow);
const request = JSON.parse(fs.readFileSync(0, 'utf8'));
const OPTIONS = Object.assign({}, HARD_FILTERS_OFF, { maxResults: 40 });

function contextFor(I, vacancy) {
  const jobText = vacancyQuery(vacancy);
  return buildContext(I, jobText, OPTIONS, I.extractMaxSalary(String(jobText || '').trim()));
}

// The v1 score (v1:368-419 with the filters off and an empty salary) for given
// token weights. With weight(t) = 1 it must equal the engine's scoreCandidate.
function score(I, context, candidate, candidateMap, weight) {
  const w = (tf) => Object.fromEntries(Object.entries(tf).map(([t, x]) => [t, x * weight(t)]));
  const similarity = I.cosineSimilarity(w(context.jobTf), w(I.weightedTfFromMap(candidateMap)));
  let rawScore = similarity * I.gradeMultiplier(context.grade, candidate.grade) * 100;
  const tokenList = Object.keys(candidateMap);
  let domainBonus = 0;
  Object.keys(context.jobDomains).forEach((domain) => {
    const hits = tokenList.filter((t) => I.CLUSTERS[domain].includes(t)).length;
    domainBonus = Math.max(domainBonus, Math.min((hits / 3) * 8, 12));
  });
  const level = candidate.verification_level;
  const verificationBonus = level >= 3 ? 12 : level === 2 ? 8 : level === 1 ? 4 : 0;
  const activeBonus = candidate.looking_for_work ? 4 : 0;
  return { rawScore: Math.max(0, rawScore + Math.min(domainBonus + verificationBonus + activeBonus, 25)), domainBonus };
}

// ---- counterfactual "v1 with IDF"
const I1 = ENGINES.v1;
const candidates = rows.map(I1.normalizeCandidate);
const candMaps = candidates.map((c) => I1.expandImplied(I1.tokenize(I1.candidateText(c))));
const df = {};
candMaps.forEach((m) => Object.keys(m).forEach((t) => { df[t] = (df[t] || 0) + 1; }));
const N = candidates.length;
const idf = (t) => Math.log((1 + N) / (1 + (df[t] || 0))) + 1;

const idfRankings = {};
vacancies.forEach((vacancy) => {
  const context = contextFor(I1, vacancy);
  candidates.forEach((c, i) => {
    const own = I1.scoreCandidate(context, c).rawScore;
    const replica = score(I1, context, c, candMaps[i], () => 1).rawScore;
    if (Math.abs(own - replica) > 1e-9) throw new Error(`${vacancy.id}/${c.id}: replica of the v1 score differs from the engine`);
  });
  const scored = candidates.map((c, i) => ({ id: c.id, raw: score(I1, context, c, candMaps[i], idf).rawScore }));
  scored.sort((a, b) => b.raw - a.raw); // stable: ties keep the order of profiles.jsonl, as in the harness
  idfRankings[vacancy.id] = scored.map((s) => s.id);
});

// ---- vacancy tokens added or removed by the fixed tokenizer
function tokenChange(text) {
  const a = new Set(ENGINES.v1.tokenize(text));
  const b = new Set(ENGINES.fixtok.tokenize(text));
  const plain = text.replace(/-/g, ' ');
  const plainV1 = new Set(ENGINES.v1.tokenize(plain));
  const plainFix = new Set(ENGINES.fixtok.tokenize(plain));
  const techAdded = [...plainFix].filter((t) => !plainV1.has(t)).sort();
  const tech = techAdded.length > 0 || [...plainV1].some((t) => !plainFix.has(t));
  return { added: [...b].filter((t) => !a.has(t)).sort(), removed: [...a].filter((t) => !b.has(t)).sort(),
    hyphen: [...a].some((t) => t.includes('-')), tech, tech_added: techAdded };
}
const tokenChanges = {
  vacancies: Object.fromEntries(vacancies.map((v) => [v.id, tokenChange(v.text)])),
  profiles: Object.fromEntries(candidates.map((c) => [c.id, tokenChange(I1.candidateText(c))])),
};

// ---- token details of the requested pairs
const vacancyById = Object.fromEntries(vacancies.map((v) => [v.id, v]));
const rowById = Object.fromEntries(rows.map((r) => [r.id, r]));
const synonymTokens = (text) => {
  const withSyn = new Set(I1.tokenize(text));
  const without = new Set(NOSYN.tokenize(text));
  return new Set([...withSyn].filter((t) => !without.has(t)));
};

function explain(name, vacancy, row) {
  const I = ENGINES[name];
  const context = contextFor(I, vacancy);
  const candidate = I.normalizeCandidate(row);
  const text = I.candidateText(candidate);
  const candMap = I.expandImplied(I.tokenize(text));
  const jobMap = I.expandImplied(context.jobTokens);
  const candTf = I.weightedTfFromMap(candMap);
  const norm = (tf) => Math.sqrt(Object.values(tf).reduce((s, x) => s + x * x, 0));
  const denom = norm(context.jobTf) * norm(candTf);
  const cosine = I.cosineSimilarity(context.jobTf, candTf);
  const synJob = name === 'v1' ? synonymTokens(vacancy.text) : new Set();
  const synCand = name === 'v1' ? synonymTokens(text) : new Set();
  const tokens = Object.keys(context.jobTf).filter((t) => candTf[t]).map((t) => ({
    token: t,
    display: I.displayToken(t),
    share: cosine > 0 ? (context.jobTf[t] * candTf[t]) / denom / cosine : 0,
    df: (df[t] || 0) / N,
    implied: jobMap[t] < 1 || candMap[t] < 1,
    synonym: synJob.has(t) || synCand.has(t),
  })).sort((x, y) => y.share - x.share);
  const s = score(I, context, candidate, candMap, () => 1);
  return { cosine, grade_multiplier: I.gradeMultiplier(context.grade, candidate.grade), domain_bonus: s.domainBonus, raw_score: s.rawScore, tokens };
}

const pairs = (request.pairs || []).map(({ vacancy_id: vid, profile_id: pid }) => {
  const vacancy = vacancyById[vid];
  const row = rowById[pid];
  if (!vacancy || !row) throw new Error(`unknown pair ${vid}/${pid}`);
  const out = { vacancy_id: vid, profile_id: pid };
  Object.keys(ENGINES).forEach((name) => { out[name] = explain(name, vacancy, row); });
  const text = ENGINES.v1.candidateText(ENGINES.v1.normalizeCandidate(row));
  out.profile_tokens = { v1: [...new Set(ENGINES.v1.tokenize(text))], fixtok: [...new Set(ENGINES.fixtok.tokenize(text))] };
  return out;
});

const texts = (request.texts || []).map((text) => ({ text, v1: ENGINES.v1.tokenize(text), fixtok: ENGINES.fixtok.tokenize(text) }));

const vacancyDomains = Object.fromEntries(vacancies.map((v) => [v.id, Object.fromEntries(Object.keys(ENGINES).map(
  (name) => [name, contextFor(ENGINES[name], v).jobDomains]))]));

process.stdout.write(JSON.stringify({ idf_rankings: idfRankings, token_changes: tokenChanges, pairs, texts,
  vacancy_domains: vacancyDomains }));
