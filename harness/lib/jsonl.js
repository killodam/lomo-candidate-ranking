'use strict';

const fs = require('fs');
const path = require('path');

// Reads a JSONL file. Empty lines are skipped. Every record keeps its 1-based
// line number so validation errors can point at the exact place in the file.
function readJsonl(file) {
  const text = fs.readFileSync(file, 'utf8');
  const records = [];
  text.split(/\r?\n/).forEach((line, index) => {
    if (!line.trim()) return;
    try {
      records.push({ line: index + 1, value: JSON.parse(line) });
    } catch (error) {
      throw new Error(`${file}:${index + 1}: invalid JSON: ${error.message}`);
    }
  });
  return records;
}

function writeJsonl(file, records) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const body = records.map((record) => JSON.stringify(record)).join('\n');
  fs.writeFileSync(file, records.length ? body + '\n' : '');
}

module.exports = { readJsonl, writeJsonl };
