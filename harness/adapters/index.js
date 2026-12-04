'use strict';

// One adapter: the baseline engine backend_deterministic_v1 (alias v1).
// "all" is kept as an engine name so that the same commands work if more
// adapters are added.
const ADAPTERS = [
  require('./backend_deterministic_v1'),
];

function resolveEngines(name) {
  if (name === 'all') return ADAPTERS.slice();
  const adapter = ADAPTERS.find((a) => a.name === name || a.aliases.includes(name));
  if (!adapter) {
    const known = ADAPTERS.map((a) => `${a.name} (${a.aliases.join(', ')})`).join('; ');
    throw new Error(`Unknown engine "${name}". Known: ${known}; or "all"`);
  }
  return [adapter];
}

module.exports = { ADAPTERS, resolveEngines };
