'use strict';

// ADAPTERS: the baseline engine backend_deterministic_v1 (alias v1). The
// engine name "all" runs them; the smoke test, the self-test and
// harness/sanity_table.js use this list.
// VARIANTS: the RQ3 variants of v1 (fixed tokenizer, dictionary ablations).
// The engine name "rq3" runs them; analysis/rq3_tokenizer.py and
// analysis/v1_errors.py read their runs.
const ADAPTERS = [
  require('./backend_deterministic_v1'),
];
const VARIANTS = [
  require('./backend_deterministic_v1_fixtok'),
  ...require('./v1_ablations'),
];

function resolveEngines(name) {
  if (name === 'all') return ADAPTERS.slice();
  if (name === 'rq3') return VARIANTS.slice();
  const adapter = ADAPTERS.concat(VARIANTS).find((a) => a.name === name || a.aliases.includes(name));
  if (!adapter) {
    const known = ADAPTERS.concat(VARIANTS).map((a) => `${a.name} (${a.aliases.join(', ')})`).join('; ');
    throw new Error(`Unknown engine "${name}". Known: ${known}; or "all" (baseline), "rq3" (RQ3 variants)`);
  }
  return [adapter];
}

module.exports = { ADAPTERS, VARIANTS, resolveEngines };
