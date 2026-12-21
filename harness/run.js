#!/usr/bin/env node
'use strict';

// Usage:
//   node harness/run.js --engine <name|all> [--data <dir>] [--out <dir>]
//
//   --engine  backend_deterministic_v1 (v1) | all (the baseline) | rq3 (the RQ3 variants of v1:
//             backend_deterministic_v1_fixtok, _nosyn, _noimpl, _nodict) | one variant name
//   --data    directory with vacancies.jsonl and profiles.jsonl (default: data)
//   --out     output directory (default: runs); writes <out>/<engine>.jsonl
//
// For every vacancy, every profile is ranked (not only the top). Output line:
//   {"vacancy_id", "engine", "engine_returned", "ranked": [{"profile_id", "score", "rank"}]}
// See docs/DATA_SCHEMA.md and docs/HARNESS.md.

const path = require('path');
const { readJsonl, writeJsonl } = require('./lib/jsonl');
const { validateAll, validateVacancy, validateProfile } = require('./lib/schema');
const { resolveEngines } = require('./adapters');

const ROOT = path.resolve(__dirname, '..');

// Paths inside the coursework folder are shown relative to it, others as is.
function displayPath(file) {
  return file.startsWith(ROOT + path.sep) ? path.relative(ROOT, file) : file;
}

function parseArgs(argv) {
  const args = { engine: null, data: 'data', out: 'runs' };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    const value = argv[i + 1];
    if (key === '--engine' || key === '--data' || key === '--out') {
      if (value === undefined || value.startsWith('--')) throw new Error(`${key} needs a value`);
      args[key.slice(2)] = value;
      i += 1;
    } else if (key === '--help' || key === '-h') {
      args.help = true;
    } else {
      throw new Error(`Unknown argument: ${key}`);
    }
  }
  return args;
}

function usage() {
  return 'Usage: node harness/run.js --engine <backend_deterministic_v1|v1|all|rq3|variant name> [--data <dir>] [--out <dir>]';
}

// In its original setting v1 received a non-empty query of at most
// MAX_QUERY characters. The harness calls the ranking function directly and
// does not cut the text, so it only warns.
const MAX_QUERY = 4000;
function warnOnQueryLength(vacancies) {
  vacancies.forEach((v) => {
    const length = v.text.trim().length;
    if (length < 1 || length > MAX_QUERY) {
      process.stderr.write(`warning: vacancy ${v.id}: text length ${length} is outside 1..${MAX_QUERY} characters\n`);
    }
  });
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.engine) {
    process.stdout.write(usage() + '\n');
    process.exit(args.help ? 0 : 1);
  }
  const engines = resolveEngines(args.engine);
  const dataDir = path.resolve(ROOT, args.data);
  const outDir = path.resolve(ROOT, args.out);
  const vacancyFile = path.join(dataDir, 'vacancies.jsonl');
  const profileFile = path.join(dataDir, 'profiles.jsonl');

  const vacancies = validateAll(readJsonl(vacancyFile), validateVacancy, displayPath(vacancyFile));
  const profiles = validateAll(readJsonl(profileFile), validateProfile, displayPath(profileFile));
  if (!vacancies.length) throw new Error(`${vacancyFile}: no vacancies`);
  if (!profiles.length) throw new Error(`${profileFile}: no profiles`);
  warnOnQueryLength(vacancies);

  engines.forEach((adapter) => {
    const started = Date.now();
    const records = vacancies.map((vacancy) => {
      const result = adapter.rank(vacancy, profiles);
      if (result.ranked.length !== profiles.length) {
        throw new Error(`${adapter.name}: vacancy ${vacancy.id} ranked ${result.ranked.length} of ${profiles.length} profiles`);
      }
      return {
        vacancy_id: vacancy.id,
        engine: adapter.name,
        engine_returned: result.engine_returned,
        ranked: result.ranked,
      };
    });
    const outFile = path.join(outDir, `${adapter.name}.jsonl`);
    writeJsonl(outFile, records);
    process.stdout.write(`${adapter.name}: ${vacancies.length} vacancies x ${profiles.length} profiles -> ` +
      `${displayPath(outFile)} (${Date.now() - started} ms)\n`);
  });
}

try {
  main();
} catch (error) {
  process.stderr.write(`error: ${error.message}\n`);
  process.exit(1);
}
