'use strict';

// Adapter for engines/backend_deterministic_v1.js ("backend-deterministic-v1").
// Public function: matchCandidates(jobText, opts, rows) (v1:457-503).
// The module has no require() calls at all; the loader gives it no stubs, so
// any require would fail loudly. The ranking steps are in v1_family.js.

const { makeV1Adapter } = require('./v1_family');

module.exports = makeV1Adapter({
  name: 'backend_deterministic_v1',
  aliases: ['v1'],
  file: 'backend_deterministic_v1.js',
});
