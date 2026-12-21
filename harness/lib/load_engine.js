'use strict';

// Loads an engine file from engines/ WITHOUT modifying it on disk.
//
// - The file is checked against the SHA-256 recorded in engines/SOURCES.md,
//   so a run can never silently use an edited engine.
// - Internal functions are exposed by appending one statement to the source
//   text in memory (the file itself is untouched). The harness needs them to
//   rank ALL profiles: the public function cuts the list (top-40, score > 5).
// - The file is compiled with vm.compileFunction as a CommonJS module with our
//   own `require`: only the modules listed in `stubs` and the built-ins in
//   ALLOWED_BUILTINS resolve, any other require() fails loudly.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ENGINES_DIR = path.resolve(__dirname, '..', '..', 'engines');

// Values copied from engines/SOURCES.md.
const EXPECTED_SHA256 = {
  'backend_deterministic_v1.js': 'e157434191e6c000b8f827e75d04f5ed177e2a8eb67103a87779ed0bb0c42fab',
  'backend_deterministic_v1_fixtok.js': 'c02cbf6cfa7ed0de8c1071ef2d16afd235990d8b95cd4c3633ea69b81d9d67c7',
};

function readVerified(fileName) {
  const file = path.join(ENGINES_DIR, fileName);
  const source = fs.readFileSync(file, 'utf8');
  const actual = crypto.createHash('sha256').update(source, 'utf8').digest('hex');
  const expected = EXPECTED_SHA256[fileName];
  if (!expected) throw new Error(`No recorded checksum for engines/${fileName}`);
  if (actual !== expected) {
    throw new Error(`engines/${fileName} differs from the version recorded in engines/SOURCES.md ` +
      `(sha256 ${actual}, expected ${expected}). Engine files must stay unmodified.`);
  }
  return { file, source };
}

const ALLOWED_BUILTINS = new Set(['crypto']);

function loadEngine(fileName, { stubs = {}, expose = [] } = {}) {
  const { file, source } = readVerified(fileName);
  const code = source + '\n;module.exports.__harnessInternals = { ' + expose.join(', ') + ' };\n';
  const compiled = vm.compileFunction(code, ['exports', 'require', 'module', '__filename', '__dirname'], {
    filename: file,
  });
  const requested = [];
  const engineRequire = (id) => {
    requested.push(id);
    if (Object.prototype.hasOwnProperty.call(stubs, id)) return stubs[id];
    if (ALLOWED_BUILTINS.has(id)) return require(id);
    throw new Error(`engines/${fileName} requires "${id}", which the harness does not provide`);
  };
  const module = { exports: {} };
  compiled.call(module.exports, module.exports, engineRequire, module, file, path.dirname(file));
  const internals = module.exports.__harnessInternals;
  delete module.exports.__harnessInternals;
  return { api: module.exports, internals, requested, file };
}

module.exports = { loadEngine, EXPECTED_SHA256, ENGINES_DIR };
