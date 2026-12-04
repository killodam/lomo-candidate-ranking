#!/usr/bin/env node
'use strict';

// Selects the 80 pool pairs for the author's blind check of the LLM labels.
// This is the code the author used; the selection logic below is copied
// unchanged (see annotation/LLM_PROTOCOL.md, section 10).
//
// Usage:
//   node analysis/select_human_check.js           print the 80 pair_id values, one per line
//   node analysis/select_human_check.js --check   compare them with annotation/human_check.csv
//                                                 (same pairs, same order); exit 1 on a mismatch
//
// Inputs:
//   annotation/sheet_main.csv   all 502 pairs; the row order of this file is the input order
//   annotation/llm_labels.csv   llm_score and rationale of every pair
// A pair is "doubtful" if its rationale contains «сомнение» ("doubt"). The
// vacancy of a pair is the first 3 characters of its vacancy cell (v01..v30).
//
// Sample: 50 doubtful pairs, taken round-robin over the vacancies (in vacancy
// order) after one shuffle of all doubtful pairs; 30 other pairs: 8, 7, 7, 8
// pairs with LLM score 0, 1, 2, 3, each group shuffled separately. Random
// numbers: a linear congruential generator with seed 20261204, one generator
// for the whole script, called in this order: the shuffle of the doubtful
// pairs, then the four shuffles of the other pairs (scores 0, 1, 2, 3).
// Note: s * 1103515245 can exceed 2^53, so JavaScript computes it in double
// precision with rounding. The original code did the same; it is kept as is,
// because an exact integer version would select other pairs.

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

// RFC 4180 CSV: quoted cells may contain commas, quotes ("") and line breaks.
function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i += 1; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

function readCsv(file) {
  const [header, ...rows] = parseCsv(fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/^﻿/, ''));
  return rows.filter((r) => r.length > 1).map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]])));
}

const sheet = readCsv('annotation/sheet_main.csv');
const labels = Object.fromEntries(readCsv('annotation/llm_labels.csv').map((r) => [r.pair_id, r]));
if (sheet.length !== 502 || sheet.some((r) => !labels[r.pair_id])) {
  throw new Error('annotation/sheet_main.csv and annotation/llm_labels.csv do not describe the same 502 pairs');
}
// rows = all 502 pairs in the order of sheet_main: {id, vac, score, doubt}
const rows = sheet.map((r) => ({
  id: r.pair_id,
  vac: r.vacancy.slice(0, 3),
  score: Number(labels[r.pair_id].llm_score),
  doubt: labels[r.pair_id].rationale.includes('сомнение'),
}));

// ---- selection logic, unchanged
let s = 20261204; function rnd() { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; }
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const d = rows.filter((r) => r.doubt), nd = rows.filter((r) => !r.doubt);
const byV = {}; shuffle(d).forEach((r) => (byV[r.vac] = byV[r.vac] || []).push(r));
let pickD = []; while (pickD.length < 50) { for (const v of Object.keys(byV).sort()) { if (byV[v].length && pickD.length < 50) pickD.push(byV[v].shift()); } }
let pickN = []; const need = { 0: 8, 1: 7, 2: 7, 3: 8 };
for (const sc of [0, 1, 2, 3]) pickN = pickN.concat(shuffle(nd.filter((r) => r.score === sc)).slice(0, need[sc]));
const pick = pickD.concat(pickN).sort((a, b) => a.vac.localeCompare(b.vac) || a.id.localeCompare(b.id));
// ---- end of the selection logic

const selected = pick.map((r) => r.id);

if (process.argv.includes('--check')) {
  const expected = readCsv('annotation/human_check.csv').map((r) => r.pair_id);
  const sameSet = expected.length === selected.length && expected.every((id) => selected.includes(id));
  const sameOrder = sameSet && expected.every((id, i) => id === selected[i]);
  const summary = `doubtful ${pickD.length} of ${d.length}, other ${pickN.length} of ${nd.length}`;
  if (!sameOrder) {
    const missing = expected.filter((id) => !selected.includes(id));
    const extra = selected.filter((id) => !expected.includes(id));
    process.stderr.write(`select_human_check: the selection differs from annotation/human_check.csv (${summary}).\n` +
      (sameSet ? 'Same pairs, different order.\n' : `In the file only: ${missing.join(' ')}\nSelected only: ${extra.join(' ')}\n`));
    process.exit(1);
  }
  process.stdout.write(`select_human_check: the ${selected.length} selected pairs match annotation/human_check.csv in the same order (${summary})\n`);
} else {
  process.stdout.write(selected.join('\n') + '\n');
}
