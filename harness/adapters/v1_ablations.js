'use strict';

// Dictionary ablations of v1 (RQ3). Each adapter loads the unchanged
// engines/backend_deterministic_v1.js (SHA-256 checked) and, before the first
// run, empties one or both dictionaries of the loaded module IN MEMORY:
// - SYNONYMS (v1:1-71): normalizeToken then returns the word as it is, for
//   example "питон" stays "питон" and "k8s" stays "k8s";
// - IMPLIED (v1:73-91): expandImplied then adds no implied tokens, so a
//   profile vector holds only the tokens of its own text.
// Everything else (tokenizer, stop words, stemmer, clusters, weights, grade
// multiplier, bonuses) is the code of v1. The file on disk is not changed.

const { makeV1Adapter } = require('./v1_family');

function clear(dictionary) {
  Object.keys(dictionary).forEach((key) => { delete dictionary[key]; });
}

const ENGINE_FILE = 'backend_deterministic_v1.js';

module.exports = [
  makeV1Adapter({
    name: 'backend_deterministic_v1_nosyn',
    aliases: ['v1-nosyn'],
    file: ENGINE_FILE,
    prepare: (I) => clear(I.SYNONYMS),
  }),
  makeV1Adapter({
    name: 'backend_deterministic_v1_noimpl',
    aliases: ['v1-noimpl'],
    file: ENGINE_FILE,
    prepare: (I) => clear(I.IMPLIED),
  }),
  makeV1Adapter({
    name: 'backend_deterministic_v1_nodict',
    aliases: ['v1-nodict'],
    file: ENGINE_FILE,
    prepare: (I) => { clear(I.SYNONYMS); clear(I.IMPLIED); },
  }),
];
