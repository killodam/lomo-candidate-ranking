'use strict';

// Inflection-aware term matching for the generator checks.
//
// Text and terms are split into words ([letters/digits]+, lower case, ё→е).
// A term matches when its words occur consecutively in the text. Two Cyrillic
// words match when they are the same stem (3+ letters) plus a common Russian
// ending each: "управленческий учёт" matches "управленческого учёта",
// "моделирование" matches "моделированием", but "аудит" does not match
// "аудитор" ("-ор" is not an ending). Latin words and numbers must be equal.
// A "p:" prefix turns a pattern into a plain word prefix: "p:английск"
// matches "английский", "английском", ...

const ENDINGS = new Set(['', 'а', 'я', 'о', 'е', 'ы', 'и', 'у', 'ю', 'ь', 'й', 'ом', 'ем', 'ам', 'ям', 'ах', 'ях', 'ов', 'ев', 'ей', 'ой', 'ий', 'ый', 'ая', 'яя', 'ое', 'ее', 'ые', 'ие', 'ую', 'юю', 'ых', 'их', 'ым', 'им', 'ия', 'ии', 'ию', 'ье', 'ья', 'ьи', 'ью', 'ого', 'его', 'ему', 'ому', 'ыми', 'ими', 'ями', 'ами', 'ием', 'иям', 'иях', 'ией', 'иями']);
const CYRILLIC = /[а-я]/;

function words(text) {
  return String(text).toLowerCase().replace(/ё/g, 'е').match(/[\p{L}\p{N}]+/gu) || [];
}

function sameWord(a, b) {
  if (a === b) return true;
  if (!CYRILLIC.test(a) || !CYRILLIC.test(b)) return false;
  for (let cut = 0; cut <= 4 && a.length - cut >= 3; cut += 1) {
    const stem = a.slice(0, a.length - cut);
    if (ENDINGS.has(a.slice(stem.length)) && b.startsWith(stem) && ENDINGS.has(b.slice(stem.length))) return true;
  }
  return false;
}

// Stem used to count shared words (lexical overlap): the word minus the
// longest common ending.
function base(word) {
  if (!CYRILLIC.test(word)) return word;
  for (let cut = 4; cut >= 1; cut -= 1) {
    if (word.length - cut >= 3 && ENDINGS.has(word.slice(-cut))) return word.slice(0, -cut);
  }
  return word;
}

// Function words are skipped when terms are matched, so "отчётность в Банк
// России" also matches "отчётности для Банка России".
const FUNCTION_WORDS = new Set(['в', 'во', 'на', 'с', 'со', 'по', 'для', 'и', 'или', 'о', 'об', 'к', 'ко', 'у', 'из', 'от', 'до', 'за', 'при', 'над', 'под', 'а', 'the', 'of', 'and', 'in', 'for', 'to', 'on', 'with', 'at']);
const content = (list) => list.filter((w) => !FUNCTION_WORDS.has(w));

// With { versions: true } a version number glued to a word does not make it a
// different name: "Python3" counts as "python", "HTML5" as "html", "НПР1" as
// "нпр" (only when 3+ letters remain, so "B2" and "ES6" stay as they are).
const stripVersion = (w) => w.replace(/^(\p{L}{3,})\d+$/u, '$1');
const prepare = (text, opts) => {
  const list = content(words(text));
  return opts && opts.versions ? list.map(stripVersion) : list;
};

// Compiles a term (or a "p:" prefix pattern) into a matcher over word lists.
function compileTerm(term, opts) {
  if (term.startsWith('p:')) {
    const prefix = words(term.slice(2)).join('');
    return { term, test: (list) => list.some((w) => w.startsWith(prefix)) };
  }
  const parts = prepare(term, opts);
  if (!parts.length) throw new Error(`empty term "${term}"`);
  return {
    term,
    test: (list) => {
      for (let i = 0; i + parts.length <= list.length; i += 1) {
        let ok = true;
        for (let k = 0; k < parts.length && ok; k += 1) ok = sameWord(parts[k], list[i + k]);
        if (ok) return true;
      }
      return false;
    },
  };
}

// Returns the terms that occur in the text. Pass the same opts as to
// compileTerm.
function findTerms(text, compiled, opts) {
  const list = prepare(text, opts);
  return compiled.filter((c) => c.test(list)).map((c) => c.term);
}

module.exports = { words, base, sameWord, compileTerm, findTerms };
