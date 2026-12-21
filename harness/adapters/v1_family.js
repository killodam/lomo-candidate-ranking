'use strict';

// One adapter for the v1 engine and its RQ3 variants. Every variant runs an
// engine file from engines/ (SHA-256 checked by the loader) through the same
// two steps:
// 1. the engine's own public function matchCandidates (at most 40 results);
// 2. the full ranking of all profiles with the engine's own scoring functions,
//    checked against step 1 (assertPrefix).
// `prepare` may change the loaded engine IN MEMORY before the first run (the
// dictionary ablations in v1_ablations.js clear a dictionary this way). The
// file on disk is never changed.

const { loadEngine } = require('../lib/load_engine');
const { toLomoRow, vacancyQuery } = require('../lib/lomo_row');
const { assertPrefix } = require('../lib/consistency');
const { HARD_FILTERS_OFF, toRankedOutput } = require('./common');
const { SCORING_INTERNALS, buildContext, scoreAll } = require('./v1_scoring');

// Module-level dictionaries of the engine. They are exposed so that a variant
// can clear them in memory and so that harness/selftest.js can compare them.
const DICTIONARIES = ['SYNONYMS', 'IMPLIED', 'CLUSTERS', 'SKILL_TOKENS', 'STOP_WORDS'];

function makeV1Adapter({ name, aliases, file, prepare }) {
  let engine = null;
  function load() {
    if (!engine) {
      engine = loadEngine(file, { stubs: {}, expose: SCORING_INTERNALS.concat(DICTIONARIES) });
      if (prepare) prepare(engine.internals);
    }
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
    const scored = scoreAll(I, context, rows, `${name} vacancy=${vacancy.id}`);

    const full = scored.map((r) => ({ id: r.candidate.id, score: r.score, raw: Number(r.rawScore.toFixed(3)) }));
    assertPrefix(`${name} vacancy=${vacancy.id}`,
      pub.results.map((r) => ({ id: r.candidate.id, score: r.score, raw: r.rawScore })), full);

    return { ranked: toRankedOutput(full), engine_returned: pub.results.length };
  }

  return { name, aliases, file, rank, load };
}

module.exports = { makeV1Adapter, DICTIONARIES };
