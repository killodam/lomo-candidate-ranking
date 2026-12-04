'use strict';

// Adapter for engines/backend_deterministic_v1.js ("backend-deterministic-v1").
// Public function: matchCandidates(jobText, opts, rows) (v1:457-503).
// The module has no require() calls at all; the loader gives it no stubs, so
// any require would fail loudly.

const { loadEngine } = require('../lib/load_engine');
const { toLomoRow, vacancyQuery } = require('../lib/lomo_row');
const { assertPrefix } = require('../lib/consistency');
const { HARD_FILTERS_OFF, toRankedOutput } = require('./common');
const { SCORING_INTERNALS, buildContext, scoreAll } = require('./v1_scoring');

let engine = null;
function load() {
  if (!engine) engine = loadEngine('backend_deterministic_v1.js', { stubs: {}, expose: SCORING_INTERNALS });
  return engine;
}

function rank(vacancy, profiles) {
  const { api, internals: I } = load();
  const jobText = vacancyQuery(vacancy);
  const rows = profiles.map(toLomoRow);
  const options = Object.assign({}, HARD_FILTERS_OFF, { maxResults: 40 });

  // 1. The engine's own public function (returns at most 40, v1:478).
  const pub = api.matchCandidates(jobText, options, rows);

  // 2. Full ranking: v1:459-480 without the slice (v1:478) and without the
  //    "score > 5 || results.length <= 3" cut (v1:494). Ties keep input order,
  //    exactly as the engine's stable sort does.
  const context = buildContext(I, jobText, options, I.extractMaxSalary(String(jobText || '').trim()));
  const scored = scoreAll(I, context, rows, `backend_deterministic_v1 vacancy=${vacancy.id}`);

  const full = scored.map((r) => ({ id: r.candidate.id, score: r.score, raw: Number(r.rawScore.toFixed(3)) }));
  assertPrefix(`backend_deterministic_v1 vacancy=${vacancy.id}`,
    pub.results.map((r) => ({ id: r.candidate.id, score: r.score, raw: r.rawScore })), full);

  return { ranked: toRankedOutput(full), engine_returned: pub.results.length };
}

module.exports = { name: 'backend_deterministic_v1', aliases: ['v1'], rank, load };
