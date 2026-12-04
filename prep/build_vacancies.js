#!/usr/bin/env node
'use strict';

// Usage:
//   node prep/build_vacancies.js [--removed]
//
// Reads the manual hh.ru dump data/raw_manual/vacancies.txt (blocks
// "=== vNN" with the fields category, grade, url, published, company, title,
// text) and the keep-list prep/vacancy_cleaning.js, then writes
//   data/vacancies.jsonl       engine input, docs/DATA_SCHEMA.md section 2
//   data/vacancies_meta.jsonl  fields the engines do not get, section 2.1
// The raw file is never modified. --removed also prints the dropped lines.
//
// Stops without writing anything if a block lacks a field or an id repeats.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { readJsonl, writeJsonl } = require('../harness/lib/jsonl');
const { validateAll, validateVacancy, GRADES } = require('../harness/lib/schema');
const cleaning = require('./vacancy_cleaning');

const ROOT = path.resolve(__dirname, '..');
const RAW_FILE = path.join(ROOT, cleaning.rawFile);
const OUT_FILE = path.join(ROOT, 'data/vacancies.jsonl');
const META_FILE = path.join(ROOT, 'data/vacancies_meta.jsonl');
const FIELDS = ['category', 'grade', 'url', 'published', 'company', 'title', 'text'];
const NON_EMPTY = ['category', 'grade', 'url', 'company', 'title'];
// In its original setting v1 received a query of at most 4000 characters
// (measured as text.trim().length, as here). Longer texts are not cut, only
// reported.
const MAX_QUERY = 4000;
const ZWSP = /​/g;

function parseRaw(content) {
  const blocks = [];
  const problems = [];
  let block = null;
  content.split(/\r?\n/).forEach((line, index) => {
    const no = index + 1;
    const head = line.match(/^=== (\S+)\s*$/);
    if (head) {
      block = { id: head[1], line: no, fields: {}, textLines: [], inText: false };
      blocks.push(block);
      return;
    }
    if (!block) {
      if (line.trim()) problems.push(`line ${no}: text before the first "=== " block`);
      return;
    }
    if (block.inText) {
      block.textLines.push({ no, line });
      return;
    }
    if (!line.trim()) return;
    const field = line.match(/^([a-z_]+):\s?(.*)$/);
    if (!field) {
      problems.push(`${block.id} (line ${no}): unexpected header line "${line.slice(0, 60)}"`);
      return;
    }
    const [, key, value] = field;
    if (!FIELDS.includes(key)) {
      problems.push(`${block.id} (line ${no}): unknown field "${key}"`);
    } else if (Object.prototype.hasOwnProperty.call(block.fields, key)) {
      problems.push(`${block.id} (line ${no}): field "${key}" is repeated`);
    } else {
      block.fields[key] = value.trim();
      if (key === 'text') {
        block.inText = true;
        if (value.trim()) block.textLines.push({ no, line: value });
      }
    }
  });

  const seen = new Map();
  blocks.forEach((b) => {
    if (seen.has(b.id)) problems.push(`${b.id} (line ${b.line}): duplicate id, first at line ${seen.get(b.id)}`);
    else seen.set(b.id, b.line);
    if (!/^v\d{2}$/.test(b.id)) problems.push(`${b.id} (line ${b.line}): id must look like vNN`);
    FIELDS.forEach((key) => {
      if (!Object.prototype.hasOwnProperty.call(b.fields, key)) problems.push(`${b.id} (line ${b.line}): missing field "${key}"`);
    });
    NON_EMPTY.forEach((key) => {
      if (b.fields[key] === '') problems.push(`${b.id} (line ${b.line}): field "${key}" is empty`);
    });
    b.rawText = b.textLines.map((t) => t.line).join('\n').trim();
    if (Object.prototype.hasOwnProperty.call(b.fields, 'text') && !b.rawText) {
      problems.push(`${b.id} (line ${b.line}): field "text" is empty`);
    }
  });
  return { blocks, problems };
}

function domainOf(id) {
  const n = Number(id.slice(1));
  if (n >= 1 && n <= 20) return 'it';
  if (n >= 21 && n <= 30) return 'finance';
  return null;
}

function cleanLine(line) {
  return line.replace(ZWSP, '').trim();
}

// Returns { text, used } or throws on any spec error. "used" maps a raw line
// number to the kept fragments, for the --removed listing.
function buildText(block, spec) {
  const byNo = new Map(block.textLines.map((t) => [t.no, t.line]));
  const pieces = [];
  const used = new Map();
  const where = `${block.id}`;
  const take = (no) => {
    if (!byNo.has(no)) throw new Error(`${where}: line ${no} is not inside the text of this vacancy`);
    if (used.has(no)) throw new Error(`${where}: line ${no} is kept twice`);
    return cleanLine(byNo.get(no));
  };
  spec.forEach((entry) => {
    if (typeof entry === 'number' || typeof entry === 'string') {
      const [from, to = from] = String(entry).split('-').map(Number);
      if (!Number.isInteger(from) || !Number.isInteger(to) || to < from) throw new Error(`${where}: bad range "${entry}"`);
      let kept = 0;
      for (let no = from; no <= to; no += 1) {
        const line = take(no);
        used.set(no, null);
        if (line) { pieces.push({ no, text: line }); kept += 1; }
      }
      if (!kept) throw new Error(`${where}: "${entry}" keeps only blank lines`);
    } else if (entry && Number.isInteger(entry.line) && Array.isArray(entry.keep) && entry.keep.length) {
      const line = take(entry.line);
      let from = 0;
      entry.keep.forEach((fragment) => {
        const at = line.indexOf(fragment, from);
        if (!fragment || at < 0) throw new Error(`${where}: line ${entry.line} has no fragment "${fragment}" (after position ${from})`);
        from = at + fragment.length;
      });
      used.set(entry.line, entry.keep);
      pieces.push({ no: entry.line, text: entry.keep.join(' ') });
    } else {
      throw new Error(`${where}: bad entry ${JSON.stringify(entry)}`);
    }
  });
  pieces.forEach((p, i) => {
    if (i && p.no <= pieces[i - 1].no) throw new Error(`${where}: line ${p.no} is out of source order`);
  });

  // Safety net for "verbatim only": every kept fragment must occur in the raw text.
  const rawClean = block.rawText.replace(ZWSP, '');
  pieces.forEach((p) => {
    (used.get(p.no) || [p.text]).forEach((fragment) => {
      if (!rawClean.includes(fragment)) throw new Error(`${where}: kept text of line ${p.no} is not verbatim`);
    });
  });
  return { text: [block.fields.title, ...pieces.map((p) => p.text)].join('\n').trim(), used };
}

function printRemoved(block, used) {
  process.stdout.write(`\n--- ${block.id} removed:\n`);
  block.textLines.forEach(({ no, line }) => {
    const clean = cleanLine(line);
    if (!clean) return;
    if (!used.has(no)) process.stdout.write(`  ${no}: ${clean}\n`);
    else if (used.get(no)) process.stdout.write(`  ${no} (partly, kept ${JSON.stringify(used.get(no))}): ${clean}\n`);
  });
}

function main() {
  const showRemoved = process.argv.includes('--removed');
  const unknown = process.argv.slice(2).filter((a) => a !== '--removed');
  if (unknown.length) throw new Error(`Unknown argument: ${unknown.join(' ')}`);

  const content = fs.readFileSync(RAW_FILE, 'utf8');
  const { blocks, problems } = parseRaw(content);
  const sha = crypto.createHash('sha256').update(content).digest('hex');
  if (sha !== cleaning.rawSha256) {
    problems.push(`file changed (sha256 ${sha}); line numbers in prep/vacancy_cleaning.js are no longer valid`);
  }
  blocks.forEach((b) => {
    if (!domainOf(b.id)) problems.push(`${b.id}: id outside v01..v30, domain unknown`);
    if (!cleaning.vacancies[b.id]) problems.push(`${b.id}: no entry in prep/vacancy_cleaning.js`);
  });
  Object.keys(cleaning.vacancies).forEach((id) => {
    if (!blocks.some((b) => b.id === id)) problems.push(`${id}: in prep/vacancy_cleaning.js but not in the raw file`);
  });
  if (problems.length) {
    throw new Error(`${cleaning.rawFile}: ${problems.length} problem(s), nothing written:\n  ${problems.join('\n  ')}`);
  }

  const warnings = [];
  const vacancies = [];
  const metas = [];
  blocks.forEach((b) => {
    const { text, used } = buildText(b, cleaning.vacancies[b.id]);
    if (showRemoved) printRemoved(b, used);
    const notes = [];
    const url = b.fields.url;
    const sourceUrl = /^https?:\/\/\S+$/.test(url) ? url : null;
    if (!sourceUrl) {
      notes.push(`url in raw file is "${url}", source_url set to null`);
      warnings.push(`${b.id}: url is "${url}", source_url set to null`);
    }
    if (!GRADES.includes(b.fields.grade)) warnings.push(`${b.id}: grade "${b.fields.grade}" is not one of ${GRADES.join(', ')}`);
    if (!/^Ключевые навыки:/m.test(b.rawText)) notes.push('no "Ключевые навыки" line in raw text');
    if (text.length > MAX_QUERY) warnings.push(`${b.id}: cleaned text is ${text.length} characters, over ${MAX_QUERY}`);
    const override = (cleaning.metaOverrides || {})[b.id] || {};
    let published = b.fields.published === 'нет' ? null : b.fields.published;
    if (Object.prototype.hasOwnProperty.call(override, 'published')) {
      published = override.published;
      notes.push(`published ${published} taken from ${override.source}`);
    }

    vacancies.push({ id: b.id, title: b.fields.title, domain: domainOf(b.id), text, source_url: sourceUrl });
    metas.push({
      id: b.id,
      category: b.fields.category,
      grade: b.fields.grade,
      company: b.fields.company,
      published,
      raw_text_length: b.rawText.length,
      text_length: text.length,
      notes,
    });
  });

  writeJsonl(OUT_FILE, vacancies);
  writeJsonl(META_FILE, metas);
  validateAll(readJsonl(OUT_FILE), validateVacancy, path.relative(ROOT, OUT_FILE));

  const rows = metas.map((m, i) => [m.id, vacancies[i].domain, m.category, m.grade, m.company, m.raw_text_length, m.text_length]);
  process.stdout.write(`\n${['id', 'domain', 'category', 'grade', 'company', 'raw', 'clean'].join('\t')}\n`);
  rows.forEach((r) => process.stdout.write(`${r.join('\t')}\n`));
  process.stdout.write(`\nwrote ${path.relative(ROOT, OUT_FILE)} and ${path.relative(ROOT, META_FILE)}: ${vacancies.length} vacancies\n`);
  warnings.forEach((w) => process.stderr.write(`warning: ${w}\n`));
}

module.exports = { parseRaw };

if (require.main === module) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`error: ${error.message}\n`);
    process.exit(1);
  }
}
