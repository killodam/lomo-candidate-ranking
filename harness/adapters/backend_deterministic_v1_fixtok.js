'use strict';

// Adapter for engines/backend_deterministic_v1_fixtok.js (RQ3): v1 with the
// fixed tokenizer. The file differs from engines/backend_deterministic_v1.js
// only in the tokenizer block and the engineVersion string
// (harness/selftest.js checks this). The ranking steps are in v1_family.js.

const { makeV1Adapter } = require('./v1_family');

module.exports = makeV1Adapter({
  name: 'backend_deterministic_v1_fixtok',
  aliases: ['v1-fixtok', 'v1_fixtok'],
  file: 'backend_deterministic_v1_fixtok.js',
});
