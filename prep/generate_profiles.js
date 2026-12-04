#!/usr/bin/env node
'use strict';

// Usage:
//   node prep/generate_profiles.js        (npm run build:profiles)
//
// Generates 300 synthetic candidate profiles for the ranking experiment:
//   data/profiles.jsonl       engine input, docs/DATA_SCHEMA.md section 3
//   data/profiles_meta.jsonl  generation intent and flags, section 3.1
// Only built-in Node modules. The same SEED always gives the same files.
//
// Pool: for each of the 30 vacancies 3 "strong", 2 "near", 2 "adjacent",
// 1 "paraphrase" and 1 "lexical_trap" profile (270), plus 90 "background"
// profiles. The intent (type, target vacancy) is written only to
// profiles_meta.jsonl; ids p001..p360 are assigned in a seeded random order,
// so neither the id nor the file order reveals it. paraphrase and
// lexical_trap are described in prep/special_profiles.js.
//
// Inputs: prep/profile_catalog.js (skills, roles, vacancy requirements),
// prep/phrase_bank.json (experience and summary phrases), data/vacancies.jsonl
// and data/vacancies_meta.jsonl. No profile may share a sequence of 6 or more
// words with any vacancy text (raw and cleaned); the generator redraws a
// profile that does and fails if it cannot avoid it.

const SEED = 20261119;

const fs = require('fs');
const path = require('path');
const { readJsonl, writeJsonl } = require('../harness/lib/jsonl');
const { validateAll, validateProfile } = require('../harness/lib/schema');
const { parseRaw } = require('./build_vacancies');
const C = require('./profile_catalog');
const S = require('./special_profiles');
const TM = require('./term_match');
const BANK = require('./phrase_bank.json');

const ROOT = path.resolve(__dirname, '..');
const OUT_FILE = path.join(ROOT, 'data/profiles.jsonl');
const META_FILE = path.join(ROOT, 'data/profiles_meta.jsonl');
const RAW_VACANCIES = path.join(ROOT, 'data/raw_manual/vacancies.txt');
const NOW = 2026;
const NGRAM = 6;
const MAX_ATTEMPTS = 50;

const TOTAL = 360;
const BASE_TYPES = ['strong', 'near', 'adjacent', 'background'];
const SPECIAL_TYPES = ['paraphrase', 'lexical_trap'];
// Subset sizes, drawn among the 300 profiles of BASE_TYPES only: paraphrase
// and lexical_trap profiles are kept complete and consistent.
const N_INCOMPLETE = { empty_skills: 10, empty_descriptions: 10, empty_summary: 10 }; // 10%
const N_CONTRADICTION = { overlapping_periods: 5, end_before_start: 5, senior_one_year: 5 }; // 5%
const N_NAMESAKE_PAIRS = 10;
const N_HYPHEN = 60; // 20% of the 300
const N_HYPHEN_SPECIAL = 12; // 20% of the 60 special profiles
const N_DESC_ONLY = { target: 27, other: 18 }; // key skills only in experience
const EDUCATION_SHARE = 0.85;
const TRAP_MIN_SHARE = 0.8;
const SERVICE_WORDS =/\b(strong|near|adjacent|background|paraphrase|lexical|trap)\b|\bv\d{2}\b/i;

// Experience bands by vacancy grade (years), and grade by years.
const BAND = { junior: [1, 2], middle: [3, 5], senior: [6, 10] };
function gradeFor(years, leadRoll) {
  if (years <= 0) return 'intern';
  if (years <= 2) return 'junior';
  if (years <= 5) return 'middle';
  if (years >= 9 && leadRoll) return 'lead';
  return 'senior';
}
function gradeMatchesYears(grade, years) {
  return grade === gradeFor(years, grade === 'lead');
}

// ---------------------------------------------------------------- random

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashString(text) {
  let h = 2166136261;
  for (const ch of text) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
// Every profile and every subset draw gets its own stream derived from SEED,
// so redrawing one profile does not change any other.
function makeRng(key) {
  const next = mulberry32(hashString(`${SEED}:${key}`));
  const rng = {
    next,
    int: (a, b) => a + Math.floor(next() * (b - a + 1)),
    chance: (p) => next() < p,
    pick: (list) => list[Math.floor(next() * list.length)],
    shuffle: (list) => {
      const a = list.slice();
      for (let i = a.length - 1; i > 0; i -= 1) {
        const j = Math.floor(next() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    },
    sample: (list, k) => rng.shuffle(list).slice(0, Math.max(0, k)),
    weighted: (pairs) => {
      let x = next() * pairs.reduce((sum, [, w]) => sum + w, 0);
      for (const [value, w] of pairs) { x -= w; if (x < 0) return value; }
      return pairs[pairs.length - 1][0];
    },
  };
  return rng;
}

// ---------------------------------------------------------------- text helpers

const norm = (text) => String(text).toLowerCase().replace(/ё/g, 'е');
const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const WB = '(?<![\\p{L}\\p{N}])';
const WE = '(?![\\p{L}\\p{N}])';
const HYPHEN_RE = /[\p{L}\p{N}#+]-[\p{L}\p{N}]/u;
const ASCII_RE = /^[\x20-\x7E]+$/;

function variantsOf(canon) {
  const variants = C.SKILLS[canon];
  if (!variants) throw new Error(`unknown skill "${canon}" (add it to SKILLS in prep/profile_catalog.js)`);
  return variants;
}
const mentionCache = new Map();
function mentionRe(canon) {
  if (!mentionCache.has(canon)) {
    mentionCache.set(canon, new RegExp(variantsOf(canon).map((v) => WB + escapeRe(norm(v)) + WE).join('|'), 'u'));
  }
  return mentionCache.get(canon);
}
const mentions = (text, canon) => mentionRe(canon).test(norm(text));
function patternRe(pattern) {
  return pattern.startsWith('w:') ? new RegExp(WB + norm(pattern.slice(2)) + WE, 'u') : new RegExp(norm(pattern), 'u');
}
function yearsText(n) {
  if (n <= 0) return 'менее года';
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} год`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} года`;
  return `${n} лет`;
}
const uniq = (list) => Array.from(new Set(list));

// ---------------------------------------------------------------- 6-word check

function words(text) {
  return norm(text).match(/[\p{L}\p{N}]+/gu) || [];
}
function ngramsOf(text) {
  const w = words(text);
  const out = [];
  for (let i = 0; i + NGRAM <= w.length; i += 1) out.push(w.slice(i, i + NGRAM).join(' '));
  return out;
}
function vacancyNgrams() {
  const set = new Set();
  const { blocks } = parseRaw(fs.readFileSync(RAW_VACANCIES, 'utf8'));
  blocks.forEach((b) => [b.fields.title, b.rawText].forEach((t) => ngramsOf(t).forEach((g) => set.add(g))));
  readJsonl(path.join(ROOT, 'data/vacancies.jsonl')).forEach(({ value }) => ngramsOf(value.text).forEach((g) => set.add(g)));
  return set;
}
function profileStrings(p) {
  return [
    p.title, p.summary, p.skills.join(', '), ...p.skills,
    ...p.experience.flatMap((e) => [e.role, e.company, e.description]),
    ...p.education.flatMap((e) => [e.university, e.program]),
  ];
}
function ngramHits(strings, vacSet) {
  const hits = [];
  strings.forEach((s) => ngramsOf(s).forEach((g) => { if (vacSet.has(g)) hits.push(g); }));
  return hits;
}
function profileText(p) {
  return profileStrings(p).join('\n');
}

// ---------------------------------------------------------------- catalog checks

function checkCatalog() {
  Object.values(C.SKILLS).flat().forEach((v) => {
    if (/[,;]/.test(v)) throw new Error(`skill variant "${v}" contains "," or ";"`);
  });
  Object.entries(C.CATEGORIES).forEach(([key, cat]) => {
    if (!BANK.categories[key]) throw new Error(`phrase bank has no category ${key}`);
    const exp = BANK.categories[key].experience.length;
    if (exp < 5 || exp > 10) throw new Error(`phrase bank ${key}: ${exp} experience phrases, expected 5..10`);
    cat.titles.plain.forEach((t) => { if (HYPHEN_RE.test(t)) throw new Error(`${key}: plain title "${t}" has a hyphen`); });
    cat.titles.hyphen.forEach((t) => { if (!HYPHEN_RE.test(t)) throw new Error(`${key}: hyphen title "${t}" has no hyphen`); });
    [...cat.core, ...cat.extra].forEach(variantsOf);
    if (!C.UNIVERSITIES[cat.edu[0]] || !C.PROGRAMS[cat.edu[1]]) throw new Error(`${key}: bad edu ${cat.edu}`);
    if (!C.SALARY[cat.salary]) throw new Error(`${key}: bad salary group`);
    cat.pools.forEach((pool) => { if (!C.COMPANIES[pool]) throw new Error(`${key}: bad company pool ${pool}`); });
  });
  Object.values(C.TECH_GROUPS).flat().forEach(variantsOf);
  Object.entries(C.VACANCY_TARGETS).forEach(([id, t]) => {
    if (!C.CATEGORIES[t.category]) throw new Error(`${id}: unknown category`);
    [...t.must, ...t.plus, t.analog.from, t.analog.to].forEach(variantsOf);
    if (!t.must.includes(t.analog.from)) throw new Error(`${id}: analog.from is not a must skill`);
    if (t.adjacent.length !== 2) throw new Error(`${id}: needs 2 adjacent roles`);
    t.adjacent.forEach((a) => {
      if (!C.CATEGORIES[a.category] || a.category === t.category) throw new Error(`${id}: bad adjacent ${a.category}`);
      a.overlap.forEach(variantsOf);
    });
  });
  const bg = C.BACKGROUND_PLAN.reduce((sum, [cat, n]) => { if (!C.CATEGORIES[cat]) throw new Error(`bad background ${cat}`); return sum + n; }, 0);
  if (bg !== 90) throw new Error(`background plan has ${bg} profiles, expected 90`);
  // paraphrase and lexical_trap data
  Object.entries(S.PARAPHRASES).forEach(([canon, p]) => {
    variantsOf(canon);
    if (!p.alt.length && !p.tasks.length) throw new Error(`paraphrase ${canon}: needs alt forms or tasks`);
    p.alt.forEach((t) => { if (/[,;]/.test(t)) throw new Error(`paraphrase alt form "${t}" contains "," or ";"`); });
    [...p.alt, ...p.tasks].forEach((t) => { if (S.RIDDLE_PATTERNS.some((re) => re.test(t))) throw new Error(`paraphrase "${t}" is a riddle instead of a name`); });
  });
  Object.entries(S.GENERIC_TITLES).forEach(([key, list]) => list.forEach((t) => {
    if (!C.CATEGORIES[key] || HYPHEN_RE.test(t)) throw new Error(`generic title ${key}: "${t}"`);
  }));
  Object.entries(C.VACANCY_TARGETS).forEach(([id, t]) => {
    t.must.forEach((c) => { if (!S.PARAPHRASES[c]) throw new Error(`${id}: no paraphrase for must skill "${c}"`); });
    const trap = S.LEXICAL_TRAPS[id];
    if (!trap || !C.CATEGORIES[trap.category] || trap.category === t.category) throw new Error(`${id}: bad lexical trap`);
    [...trap.lacks, ...trap.borrow].forEach(variantsOf);
    if (trap.borrow.some((c) => trap.lacks.includes(c))) throw new Error(`${id}: trap borrows a skill it lacks`);
    if (trap.phrases.length < 2) throw new Error(`${id}: trap needs 2+ phrases`);
  });
}

// ---------------------------------------------------------------- plan

function buildPlan() {
  const slots = [];
  Object.entries(C.VACANCY_TARGETS).forEach(([vid, t]) => {
    for (let i = 1; i <= 3; i += 1) slots.push({ key: `${vid}:strong:${i}`, type: 'strong', vacancy: vid, category: t.category });
    slots.push({ key: `${vid}:near:1`, type: 'near', vacancy: vid, category: t.category, nearKind: 'skill_analog' });
    slots.push({ key: `${vid}:near:2`, type: 'near', vacancy: vid, category: t.category, nearKind: 'less_experience' });
    t.adjacent.forEach((a, i) => slots.push({ key: `${vid}:adjacent:${i + 1}`, type: 'adjacent', vacancy: vid, category: a.category, overlap: a.overlap }));
  });
  Object.entries(C.VACANCY_TARGETS).forEach(([vid, t]) => {
    slots.push({ key: `${vid}:paraphrase:1`, type: 'paraphrase', vacancy: vid, category: t.category });
    slots.push({ key: `${vid}:lexical_trap:1`, type: 'lexical_trap', vacancy: vid, category: S.LEXICAL_TRAPS[vid].category });
  });
  C.BACKGROUND_PLAN.forEach(([cat, n]) => {
    for (let i = 1; i <= n; i += 1) slots.push({ key: `bg:${cat}:${i}`, type: 'background', vacancy: null, category: cat });
  });
  return slots;
}

// Flags that change how a profile is generated are drawn before generation.
// The 300 base profiles keep the draws of the first version (same stream over
// the same slots); the 60 special profiles get only hyphen and education flags.
function assignSubsets(allSlots) {
  const special = allSlots.filter((s) => SPECIAL_TYPES.includes(s.type));
  const rngSpecial = makeRng('subsets:special');
  rngSpecial.sample(special, N_HYPHEN_SPECIAL).forEach((s) => { s.hyphen = true; });
  rngSpecial.sample(special, Math.round(special.length * EDUCATION_SHARE)).forEach((s) => { s.hasEdu = true; });
  const slots = allSlots.filter((s) => BASE_TYPES.includes(s.type));
  const rng = makeRng('subsets');
  const free = (s) => !s.incomplete && !s.contradiction;
  rng.sample(slots.filter((s) => s.type === 'background'), N_CONTRADICTION.senior_one_year)
    .forEach((s) => { s.contradiction = 'senior_one_year'; });
  const pool = rng.shuffle(slots.filter(free));
  Object.entries(N_INCOMPLETE).forEach(([kind, n]) => {
    pool.splice(0, n).forEach((s) => { s.incomplete = kind; });
  });
  const descEligible = (s) => !s.incomplete || s.incomplete === 'empty_summary';
  const isTarget = (s) => s.type === 'strong' || s.type === 'near';
  rng.sample(slots.filter((s) => descEligible(s) && isTarget(s)), N_DESC_ONLY.target).forEach((s) => { s.descOnly = true; });
  rng.sample(slots.filter((s) => descEligible(s) && !isTarget(s)), N_DESC_ONLY.other).forEach((s) => { s.descOnly = true; });
  rng.sample(slots, N_HYPHEN).forEach((s) => { s.hyphen = true; });
  rng.sample(slots, Math.round(slots.length * EDUCATION_SHARE)).forEach((s) => { s.hasEdu = true; });
}

// ---------------------------------------------------------------- one profile

function strongYears(target, vacGrade) {
  const [lo, hi] = BAND[vacGrade];
  const from = Math.max(target.min_years, lo);
  return [from, Math.max(from, hi)];
}

function buildTimeline(rng, years) {
  const unemployed = years >= 1 && rng.chance(0.12);
  const endRef = unemployed ? NOW - rng.int(0, 1) : NOW;
  const start = endRef - years;
  let jobs = years <= 1 ? 1 : years <= 3 ? rng.int(1, 2) : years <= 6 ? rng.int(2, 3) : rng.int(2, 4);
  jobs = Math.min(jobs, Math.max(1, years));
  const inner = [];
  for (let y = start + 1; y < endRef; y += 1) inner.push(y);
  const cuts = rng.sample(inner, Math.min(jobs - 1, inner.length)).sort((a, b) => a - b);
  const bounds = [start, ...cuts, endRef];
  const timeline = [];
  for (let i = 0; i < bounds.length - 1; i += 1) timeline.push({ start_year: bounds[i], end_year: bounds[i + 1] });
  if (!unemployed) timeline[timeline.length - 1].end_year = null;
  return timeline.reverse(); // newest first, as on hh.ru
}

const GRADE_WORDS = {
  it: { junior: ['Junior'], middle: ['Middle'], senior: ['Senior'], lead: ['Lead', 'Team Lead'] },
  ru: { junior: ['Младший'], senior: ['Старший', 'Ведущий'], lead: ['Ведущий'] },
};
function withGrade(rng, base, grade, domain) {
  if (/^(Руководитель|Ведущий|Главный|Head|Senior|Lead)/.test(base)) return base;
  const cyrillic = /^[А-ЯЁ][а-яё]/.test(base);
  const table = domain === 'it' ? GRADE_WORDS.it : GRADE_WORDS.ru;
  if (domain !== 'it' && !cyrillic) return base;
  const options = table[grade];
  if (!options) return base;
  return `${rng.pick(options)} ${cyrillic ? base[0].toLowerCase() + base.slice(1) : base}`;
}

function spellVariant(rng, canon) {
  const variants = variantsOf(canon);
  return variants.length === 1 || rng.chance(0.4) ? variants[0] : rng.pick(variants.slice(1));
}

function buildEducation(rng, cat, years) {
  const unis = C.UNIVERSITIES[cat.edu[0]];
  const programs = C.PROGRAMS[cat.edu[1]];
  const first = rng.pick(unis);
  const program = rng.pick(programs);
  if (rng.chance(0.3)) {
    const master = [{ university: rng.chance(0.6) ? first : rng.pick(unis), program: rng.chance(0.5) ? program : rng.pick(programs), degree: 'master' }];
    if (['data_scientist', 'investment_analyst', 'risk_manager'].includes(cat.key) && rng.chance(0.15)) {
      master.push({ university: master[0].university, program: master[0].program, degree: 'phd' });
    }
    return [{ university: first, program, degree: 'bachelor' }, ...master];
  }
  const degree = years >= 12 ? rng.weighted([['specialist', 60], ['bachelor', 25], ['master', 15]])
    : rng.weighted([['bachelor', 55], ['specialist', 25], ['master', 20]]);
  return [{ university: first, program, degree }];
}

function generateOne(slot, attempt, vacMeta, vacSet) {
  const rng = makeRng(`${slot.key}:${attempt}`);
  const cat = Object.assign({ key: slot.category }, C.CATEGORIES[slot.category]);
  const bank = BANK.categories[slot.category];
  const target = slot.vacancy ? C.VACANCY_TARGETS[slot.vacancy] : null;
  const vacGrade = slot.vacancy ? vacMeta[slot.vacancy].grade : null;
  const isTarget = slot.type === 'strong' || slot.type === 'near';
  const analog = slot.nearKind === 'skill_analog' ? target.analog : null;

  // Near-miss by substitution: nothing in the profile may mention the replaced skill.
  const forbid = analog ? [mentionRe(analog.from), ...analog.forbid.map(patternRe)] : [];
  const isForbidden = (text) => forbid.some((re) => re.test(norm(text)));
  const allowedSkill = (canon) => !variantsOf(canon).some(isForbidden);

  // Experience in years and grade.
  let years;
  if (slot.contradiction === 'senior_one_year') years = 1;
  else if (isTarget) {
    const [lo, hi] = strongYears(target, vacGrade);
    years = slot.nearKind === 'less_experience' ? Math.max(0, lo - rng.int(1, 2)) : rng.int(lo, hi);
  } else if (slot.type === 'adjacent') years = rng.int(...BAND[vacGrade]);
  else years = rng.weighted([[0, 5], [1, 12], [2, 13], [3, 12], [4, 12], [5, 11], [6, 9], [7, 8], [8, 7], [9, 5], [10, 3], [12, 2], [14, 1]]);
  const grade = slot.contradiction === 'senior_one_year' ? 'senior' : gradeFor(years, rng.chance(0.3));

  // Skills as canonical names.
  let required = [];
  let knowledge;
  let overlapUsed = null;
  if (isTarget) {
    required = target.must.map((c) => (analog && c === analog.from ? analog.to : c));
    const plus = rng.sample(target.plus.filter(allowedSkill), rng.int(0, Math.min(3, target.plus.length)));
    const extra = rng.sample([...cat.core, ...cat.extra].filter((c) => allowedSkill(c) && !required.includes(c)), rng.int(1, 3));
    knowledge = uniq([...required, ...plus, ...extra]);
  } else if (slot.type === 'adjacent') {
    overlapUsed = rng.sample(slot.overlap, Math.min(slot.overlap.length, rng.int(2, 3)));
    knowledge = uniq([...overlapUsed, ...rng.sample(cat.core, rng.int(3, Math.min(5, cat.core.length))), ...rng.sample(cat.extra, rng.int(0, 2))]);
  } else {
    knowledge = uniq([...rng.sample(cat.core, rng.int(3, Math.min(6, cat.core.length))), ...rng.sample(cat.extra, rng.int(1, 3))]);
  }
  knowledge = rng.shuffle(knowledge);
  const spelling = {};
  knowledge.forEach((c) => { spelling[c] = spellVariant(rng, c); });

  // Key skills that appear only in the experience description.
  let moved = [];
  if (slot.incomplete === 'empty_skills') moved = isTarget ? required.slice() : [];
  else if (slot.descOnly) {
    const pool = isTarget ? required : knowledge.filter((c) => cat.core.includes(c) || (overlapUsed || []).includes(c));
    moved = rng.sample(pool, Math.min(pool.length, isTarget ? rng.int(1, 3) : rng.int(1, 2)));
  }

  // Placeholders.
  const fill = (template) => {
    const used = new Set();
    let ok = true;
    const out = template.replace(/\{(t:[a-z]+|s|years)\}/g, (whole, kind) => {
      if (kind === 'years') return yearsText(years);
      if (kind === 's') {
        const pool = knowledge.filter((c) => !used.has(c));
        const core = pool.filter((c) => cat.core.includes(c) || required.includes(c));
        const list = core.length && rng.chance(0.7) ? core : pool;
        if (!list.length) { ok = false; return whole; }
        const c = rng.pick(list);
        used.add(c);
        return rng.chance(0.5) ? spelling[c] : spellVariant(rng, c);
      }
      const group = C.TECH_GROUPS[kind.slice(2)];
      if (!group) throw new Error(`unknown placeholder ${whole}`);
      const pool = knowledge.filter((c) => group.includes(c) && !used.has(c));
      if (!pool.length) { ok = false; return whole; }
      const main = pool.filter((c) => required.includes(c) || cat.core.includes(c));
      const c = rng.pick(main.length && rng.chance(0.8) ? main : pool);
      used.add(c);
      // no version numbers here: "на Python 3 9 лет" reads badly
      const ascii = variantsOf(c).filter((v) => ASCII_RE.test(v));
      const plain = ascii.filter((v) => !/\d$/.test(v));
      if (plain.length) return rng.pick(plain);
      return ascii.length ? rng.pick(ascii) : variantsOf(c)[0];
    });
    return ok && !isForbidden(out) ? out : null;
  };

  // Title and roles.
  const titleOptions = (list) => list.filter((t) => !isForbidden(t));
  const plainTitles = titleOptions(cat.titles.plain);
  const hyphenTitles = titleOptions(cat.titles.hyphen);
  const hyphen = slot.hyphen && hyphenTitles.length > 0;
  const baseTitle = rng.pick(hyphen ? hyphenTitles : plainTitles);
  const title = slot.contradiction !== 'senior_one_year' && rng.chance(0.25) ? withGrade(rng, baseTitle, grade, cat.domain) : baseTitle;

  // Experience.
  const timeline = slot.contradiction === 'senior_one_year' ? [{ start_year: NOW - 1, end_year: null }] : buildTimeline(rng, years);
  const companies = rng.shuffle(uniq(cat.pools.flatMap((p) => C.COMPANIES[p])).filter((c) => !isForbidden(c)));
  const phrases = rng.shuffle(bank.experience);
  let next = 0;
  const experience = timeline.map((job, i) => {
    const want = i === 0 ? rng.int(2, 3) : rng.int(1, 2);
    const parts = [];
    while (parts.length < want && next < phrases.length) {
      const text = fill(phrases[next]);
      next += 1;
      if (text) parts.push(text);
    }
    for (let tries = 0; !parts.length && tries < 50; tries += 1) {
      const text = fill(rng.pick(phrases));
      if (text) parts.push(text);
    }
    if (!parts.length) throw new Error(`${slot.key}: no usable experience phrase`);
    let role = i === 0 ? title : rng.pick(plainTitles);
    if (i > 0 && i === timeline.length - 1 && years >= 5 && rng.chance(0.4)) role = withGrade(rng, role, 'junior', cat.domain);
    return { company: companies[i % companies.length], role, start_year: job.start_year, end_year: job.end_year, description: parts.join(' ') };
  });
  if (moved.length) {
    const line = rng.pick(BANK.stack_line[cat.domain === 'it' ? 'it' : 'other']).replace('{list}', moved.map((c) => spellVariant(rng, c)).join(', '));
    const job = experience[slot.incomplete === 'empty_skills' ? 0 : rng.int(0, experience.length - 1)];
    job.description = `${job.description} ${line}`;
  }
  if (slot.incomplete === 'empty_descriptions') experience.forEach((e) => { e.description = ''; });

  // Summary.
  let summary = '';
  if (slot.incomplete !== 'empty_summary') {
    // keep the bank order: the first template reads like a headline
    const k = rng.int(1, 2);
    const chosen = rng.shuffle(bank.summary.map((t, i) => i)).map((i) => [i, fill(bank.summary[i])]).filter(([, s]) => s).slice(0, k);
    summary = chosen.sort((a, b) => a[0] - b[0]).map(([, s]) => s).join(' ');
  }

  const base = C.SALARY[cat.salary][grade === 'intern' ? 'junior' : grade] * (grade === 'intern' ? 0.5 : 1);
  const profile = {
    id: null,
    title,
    grade,
    format: rng.weighted(C.FORMATS[cat.domain]),
    salary_rub: Math.round((base * (0.85 + rng.next() * 0.35)) / 5000) * 5000,
    lomo_level: 2,
    skills: slot.incomplete === 'empty_skills' ? [] : knowledge.filter((c) => !moved.includes(c)).map((c) => spelling[c]),
    experience,
    education: slot.hasEdu ? buildEducation(rng, cat, years) : [],
    summary,
  };

  // Redraw on any 6-word overlap with a vacancy.
  const hits = ngramHits(profileStrings(profile), vacSet);
  if (hits.length) return { retry: hits };

  // Intent checks: these hold by construction; a failure is a generator bug.
  const text = profileText(profile);
  required.forEach((c) => { if (!mentions(text, c)) throw new Error(`${slot.key}: required skill "${c}" is not mentioned`); });
  if (analog) {
    if (isForbidden(text)) throw new Error(`${slot.key}: replaced skill "${analog.from}" leaked into the profile`);
    if (!mentions(text, analog.to)) throw new Error(`${slot.key}: analog "${analog.to}" is not mentioned`);
  }
  const descriptions = experience.map((e) => e.description).join('\n');
  moved.forEach((c) => {
    if (!mentions(descriptions, c)) throw new Error(`${slot.key}: moved skill "${c}" is not in the experience`);
    if (profile.skills.some((s) => variantsOf(c).map(norm).includes(norm(s)))) throw new Error(`${slot.key}: moved skill "${c}" is still in skills`);
  });

  const meta = {
    id: null,
    display_name: null,
    type: slot.type,
    target_vacancy: slot.vacancy,
    role_category: slot.category,
    role_label: cat.label,
    domain: cat.domain,
    years_experience: years,
    near: null,
    shared_with_vacancy: overlapUsed,
    incomplete: slot.incomplete || null,
    contradiction: slot.contradiction || null,
    namesake_group: null,
    hyphen_title: HYPHEN_RE.test(title),
    skills_only_in_experience: moved,
    has_education: profile.education.length > 0,
  };
  if (slot.nearKind === 'skill_analog') meta.near = { kind: 'skill_analog', replaced: analog.from, with: analog.to };
  if (slot.nearKind === 'less_experience') meta.near = { kind: 'less_experience', required_years: strongYears(target, vacGrade)[0], years };
  return { profile, meta };
}

// ---------------------------------------------------------------- paraphrase and lexical_trap

// Shared assembly for the two special types. spec:
//   years, knowledge (canonical skills named in the profile), skillItems
//   (strings for skills), jobPhrases(i, total) -> extra phrases for job i,
//   clean(text) -> false if the text must not appear in this profile.
function assembleSpecial(rng, slot, cat, spec, vacSet) {
  const bank = BANK.categories[slot.category];
  const { years, knowledge, clean } = spec;
  const grade = gradeFor(years, rng.chance(0.3));
  const spelling = {};
  knowledge.forEach((c) => { spelling[c] = spec.spell ? spec.spell(c) : spellVariant(rng, c); });
  const fill = (template) => {
    const used = new Set();
    let ok = true;
    const out = template.replace(/\{(t:[a-z]+|s|years)\}/g, (whole, kind) => {
      if (kind === 'years') return yearsText(years);
      const group = kind === 's' ? null : C.TECH_GROUPS[kind.slice(2)];
      const pool = knowledge.filter((c) => !used.has(c) && (!group || group.includes(c)));
      if (!pool.length) { ok = false; return whole; }
      const c = rng.pick(pool);
      used.add(c);
      if (!group) return spelling[c];
      const ascii = variantsOf(c).filter((v) => ASCII_RE.test(v) && !/\d$/.test(v));
      return ascii.length ? rng.pick(ascii) : variantsOf(c)[0];
    });
    return ok && clean(out) ? out : null;
  };
  const pickTitle = () => {
    const own = (slot.hyphen ? cat.titles.hyphen : cat.titles.plain).filter(clean);
    const other = (slot.hyphen ? cat.titles.plain : cat.titles.hyphen).filter(clean);
    const generic = (S.GENERIC_TITLES[slot.category] || []).filter(clean);
    const list = own.length ? own : other.length ? other : generic;
    if (!list.length) throw new Error(`${slot.key}: every title names a forbidden skill`);
    return rng.pick(list);
  };
  const baseTitle = pickTitle();
  const title = rng.chance(0.25) ? withGrade(rng, baseTitle, grade, cat.domain) : baseTitle;
  const plainRoles = [...cat.titles.plain, ...(S.GENERIC_TITLES[slot.category] || [])].filter(clean);
  const timeline = buildTimeline(rng, years);
  const companies = rng.shuffle(uniq(cat.pools.flatMap((p) => C.COMPANIES[p])).filter(clean));
  const phrases = rng.shuffle(bank.experience);
  let next = 0;
  const jobParts = timeline.map((job, i) => spec.jobPhrases(i, timeline.length).slice());
  jobParts.forEach((parts, i) => {
    const want = parts.length >= 2 ? rng.int(0, 1) : rng.int(1, 2);
    let added = 0;
    while (added < want && next < phrases.length) {
      const text = fill(phrases[next]);
      next += 1;
      if (text) { parts.push(text); added += 1; }
    }
    // the bank may be used up when many phrases name forbidden skills:
    // reuse an allowed phrase, or take over a phrase from the busiest job
    for (let tries = 0; !parts.length && tries < 30; tries += 1) {
      const text = fill(rng.pick(phrases));
      if (text && !jobParts.some((p) => p.includes(text))) parts.push(text);
    }
    if (!parts.length) {
      const donor = jobParts.reduce((a, b) => (b.length > a.length ? b : a));
      if (donor.length >= 2) parts.push(donor.pop());
    }
    if (!parts.length) parts.push(null);
  });
  if (jobParts.some((parts) => parts.includes(null))) return { retry: [], leaks: ['a job without any allowed phrase'] };
  const experience = timeline.map((job, i) => {
    const role = i === 0 ? title : (plainRoles.length ? rng.pick(plainRoles) : baseTitle);
    return { company: companies[i % companies.length], role, start_year: job.start_year, end_year: job.end_year, description: jobParts[i].join(' ') };
  });
  const k = rng.int(1, 2);
  const chosen = rng.shuffle(bank.summary.map((t, i) => i)).map((i) => [i, fill(bank.summary[i])]).filter(([, s]) => s).slice(0, k);
  const summary = chosen.sort((a, b) => a[0] - b[0]).map(([, s]) => s).join(' ');
  const base = C.SALARY[cat.salary][grade === 'intern' ? 'junior' : grade] * (grade === 'intern' ? 0.5 : 1);
  const profile = {
    id: null,
    title,
    grade,
    format: rng.weighted(C.FORMATS[cat.domain]),
    salary_rub: Math.round((base * (0.85 + rng.next() * 0.35)) / 5000) * 5000,
    lomo_level: 2,
    skills: rng.shuffle([...spec.skillItems, ...knowledge.map((c) => spelling[c])]),
    experience,
    education: slot.hasEdu ? buildEducation(rng, cat, years) : [],
    summary,
  };
  const hits = ngramHits(profileStrings(profile), vacSet);
  if (hits.length) return { retry: hits };
  const leaks = profileStrings(profile).filter((s) => !clean(s));
  if (leaks.length) return { retry: [], leaks };
  const meta = {
    id: null, display_name: null, type: slot.type, target_vacancy: slot.vacancy,
    role_category: slot.category, role_label: cat.label, domain: cat.domain, years_experience: years,
    near: null, shared_with_vacancy: null, incomplete: null, contradiction: null, namesake_group: null,
    hyphen_title: HYPHEN_RE.test(title), skills_only_in_experience: [], has_education: profile.education.length > 0,
  };
  return { profile, meta };
}

// Forms in which each vacancy names its mandatory skills: catalog variants found
// in the vacancy text plus S.VACANCY_FORMS. Set in main before generation.
const VERSIONS = { versions: true };
let PARA_FORMS = null;
function buildVacancyForms(vacTexts) {
  const has = (text, form) => TM.findTerms(text, [TM.compileTerm(form, VERSIONS)], VERSIONS).length > 0;
  const out = {};
  Object.entries(S.VACANCY_FORMS).forEach(([vid, bySkill]) => Object.keys(bySkill).forEach((c) => {
    if (!C.VACANCY_TARGETS[vid] || !C.VACANCY_TARGETS[vid].must.includes(c)) throw new Error(`VACANCY_FORMS ${vid}: "${c}" is not a mandatory skill`);
  }));
  Object.entries(C.VACANCY_TARGETS).forEach(([vid, t]) => {
    out[vid] = {};
    t.must.forEach((c) => {
      const manual = (S.VACANCY_FORMS[vid] || {})[c] || [];
      manual.forEach((f) => {
        if (!f.startsWith('~') && !has(vacTexts[vid], f)) throw new Error(`VACANCY_FORMS ${vid}: "${f}" (${c}) is not in the vacancy text`);
      });
      out[vid][c] = uniq([...variantsOf(c).filter((v) => has(vacTexts[vid], v)), ...manual.map((f) => f.replace(/^~/, ''))]);
    });
  });
  return out;
}
const paraChecks = new Map();
function paraphraseCheck(vid) {
  if (!paraChecks.has(vid)) {
    const compiled = uniq(Object.values(PARA_FORMS[vid]).flat()).map((f) => TM.compileTerm(f, VERSIONS));
    paraChecks.set(vid, {
      named: (text) => TM.findTerms(text, compiled, VERSIONS),
      riddles: (text) => S.RIDDLE_PATTERNS.filter((re) => re.test(text)).map(String),
    });
  }
  return paraChecks.get(vid);
}

// Strong candidate written like a real resume: about half of the mandatory
// skills by another common form (in skills), the rest as tasks in the
// experience; no mandatory skill in the form the vacancy uses.
function generateParaphrase(slot, attempt, vacMeta, vacSet) {
  const rng = makeRng(`${slot.key}:v2:${attempt}`);
  const cat = Object.assign({ key: slot.category }, C.CATEGORIES[slot.category]);
  const target = C.VACANCY_TARGETS[slot.vacancy];
  const check = paraphraseCheck(slot.vacancy);
  const clean = (text) => check.named(text).length === 0 && check.riddles(text).length === 0;
  const [lo, hi] = strongYears(target, vacMeta[slot.vacancy].grade);
  const years = rng.int(lo, hi);
  const options = {};
  target.must.forEach((c) => {
    const p = S.PARAPHRASES[c];
    options[c] = { alt: p.alt.filter(clean), tasks: p.tasks.filter(clean) };
    if (!options[c].alt.length && !options[c].tasks.length) throw new Error(`${slot.vacancy}: every alt form and task of "${c}" names it as the vacancy does`);
  });
  const half = Math.round(target.must.length / 2);
  const forced = target.must.filter((c) => !options[c].tasks.length);
  const free = rng.shuffle(target.must.filter((c) => options[c].alt.length && options[c].tasks.length));
  const altSkills = new Set([...forced, ...free.slice(0, Math.max(0, half - forced.length))]);
  const expressed = {};
  const altItems = [];
  const tasks = [];
  target.must.forEach((c) => {
    if (altSkills.has(c)) {
      const text = rng.pick(options[c].alt);
      altItems.push(text);
      expressed[c] = { as: 'alt', text };
    } else {
      const text = rng.pick(options[c].tasks);
      tasks.push(text);
      expressed[c] = { as: 'task', text };
    }
  });
  const allowed = (c) => !target.must.includes(c) && variantsOf(c).every(clean);
  const knowledge = uniq(rng.sample(uniq([...target.plus, ...cat.core, ...cat.extra]).filter(allowed), rng.int(2, 4)));
  const order = rng.shuffle(uniq(tasks));
  const result = assembleSpecial(rng, slot, cat, {
    years, knowledge, clean, skillItems: uniq(altItems),
    // tasks spread over the jobs, newest first
    jobPhrases: (i, total) => order.filter((t, k) => k % total === i),
  }, vacSet);
  if (result.meta) result.meta.paraphrased = expressed;
  return result;
}

// Another role with many words of the vacancy but without its key competence.
function generateTrap(slot, attempt, vacMeta, vacSet) {
  const rng = makeRng(`${slot.key}:${attempt}`);
  const cat = Object.assign({ key: slot.category }, C.CATEGORIES[slot.category]);
  const trap = S.LEXICAL_TRAPS[slot.vacancy];
  const lacks = uniq(trap.lacks.flatMap(variantsOf)).map(TM.compileTerm);
  const clean = (text) => TM.findTerms(text, lacks).length === 0;
  const years = rng.int(...BAND[vacMeta[slot.vacancy].grade]);
  const allowed = (c) => !trap.lacks.includes(c) && variantsOf(c).every(clean);
  const own = [...rng.sample(cat.core.filter(allowed), rng.int(2, 4)), ...rng.sample(cat.extra.filter(allowed), rng.int(0, 2))];
  const knowledge = uniq([...trap.borrow, ...own]);
  const phrases = trap.phrases.slice();
  const result = assembleSpecial(rng, slot, cat, {
    years, knowledge, clean, skillItems: [],
    // vacancy skills are written as in the vacancy more often than usual
    spell: (c) => (trap.borrow.includes(c) && rng.chance(0.7) ? variantsOf(c)[0] : spellVariant(rng, c)),
    jobPhrases: (i, total) => (total === 1 ? (i === 0 ? phrases : []) : i === 0 ? phrases.slice(0, 2) : i === 1 ? phrases.slice(2) : []),
  }, vacSet);
  if (result.meta) { result.meta.lacks = trap.lacks; result.meta.shared_with_vacancy = trap.borrow; }
  return result;
}

// ---------------------------------------------------------------- word check

// Every word of a profile must come from the generator's own sources, and the
// text must not show signs of glued or cut phrases.
function wordVocabulary() {
  const vocab = new Set();
  const add = (t) => TM.words(String(t).replace(/\{[^}]+\}/g, ' ')).forEach((w) => vocab.add(w));
  Object.values(C.SKILLS).flat().forEach(add);
  Object.values(C.CATEGORIES).forEach((c) => [...c.titles.plain, ...c.titles.hyphen].forEach(add));
  Object.values(S.GENERIC_TITLES).flat().forEach(add);
  [C.COMPANIES, C.UNIVERSITIES, C.PROGRAMS].forEach((o) => Object.values(o).flat().forEach(add));
  Object.values(BANK.categories).forEach((c) => [...c.experience, ...c.summary].forEach(add));
  Object.values(BANK.stack_line).flat().forEach(add);
  Object.values(S.PARAPHRASES).forEach((p) => [...p.alt, ...p.tasks].forEach(add));
  Object.values(S.LEXICAL_TRAPS).forEach((t) => t.phrases.forEach(add));
  ['junior', 'middle', 'senior', 'lead', 'team', 'младший', 'старший', 'ведущий', 'менее', 'года', 'год', 'лет'].forEach(add);
  return vocab;
}
function wordProblems(profiles) {
  const vocab = wordVocabulary();
  const problems = [];
  profiles.forEach((p) => {
    const prose = [['title', p.title], ['summary', p.summary], ...p.experience.flatMap((e) => [['role', e.role], ['description', e.description]])];
    const names = [...p.skills.map((s) => ['skill', s]), ...p.experience.map((e) => ['company', e.company]),
      ...p.education.flatMap((e) => [['university', e.university], ['program', e.program]])];
    [...prose, ...names].forEach(([field, text]) => {
      TM.words(text).forEach((w) => { if (!vocab.has(w) && !/^\d+$/.test(w)) problems.push(`${p.id} ${field}: unknown word "${w}"`); });
      if (/[{}]/.test(text)) problems.push(`${p.id} ${field}: placeholder left`);
      if (/ {2}/.test(text) || text !== text.trim()) problems.push(`${p.id} ${field}: extra space`);
    });
    prose.forEach(([field, text]) => {
      if (/[\p{Ll}\d)][.!?][\p{Lu}]/u.test(text.replace(/\.NET|Контур\.Фокус|Яндекс\.\S+/g, ''))) problems.push(`${p.id} ${field}: no space after sentence end`);
      if (/\s[,:;]|\s\.(?!\p{L})/u.test(text)) problems.push(`${p.id} ${field}: space before punctuation`);
      text.split(/[.!?]\s/).forEach((sentence) => {
        const w = TM.words(sentence);
        w.forEach((x, i) => { if (i && x === w[i - 1] && !/^[\dc]+$/.test(x)) problems.push(`${p.id} ${field}: repeated word "${x}"`); });
      });
    });
  });
  return problems;
}

// Shared word stems with the vacancy text (words of 3+ letters, stop words
// excluded): a rough measure of lexical overlap.
const STOP = new Set(['для', 'при', 'или', 'как', 'что', 'это', 'все', 'его', 'так', 'над', 'под', 'без', 'про', 'and', 'the', 'for', 'with', 'опыт', 'работ', 'работы', 'лет', 'года', 'год']);
function stems(text) {
  return new Set(TM.words(text).filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w)).map(TM.base));
}
function lexicalOverlap(profile, vacancyStems) {
  let n = 0;
  stems(profileText(profile)).forEach((s) => { if (vacancyStems.has(s)) n += 1; });
  return n;
}

// ---------------------------------------------------------------- post-processing

// Overlapping periods and end_year < start_year change only years, so they are
// applied after generation to profiles that have at least two jobs.
function addContradictions(items) {
  const rng = makeRng('contradictions');
  const free = (it) => BASE_TYPES.includes(it.meta.type) && !it.meta.incomplete && !it.meta.contradiction;
  const canOverlap = (it) => it.profile.experience.some((job, i, list) => i + 1 < list.length && (job.end_year === null ? NOW : job.end_year) - job.start_year >= 1);
  rng.sample(items.filter((it) => free(it) && canOverlap(it)), N_CONTRADICTION.overlapping_periods).forEach((it) => {
    const list = it.profile.experience;
    const i = rng.pick(list.map((job, k) => k).filter((k) => k + 1 < list.length && (list[k].end_year === null ? NOW : list[k].end_year) - list[k].start_year >= 1));
    const newer = list[i];
    const older = list[i + 1];
    const limit = newer.end_year === null ? NOW : newer.end_year;
    older.end_year = Math.min(limit, newer.start_year + rng.int(1, 2));
    it.meta.contradiction = 'overlapping_periods';
  });
  const canEnd = (it) => it.profile.experience.length >= 2 && it.profile.experience.some((job) => job.end_year !== null);
  rng.sample(items.filter((it) => free(it) && canEnd(it)), N_CONTRADICTION.end_before_start).forEach((it) => {
    const job = rng.pick(it.profile.experience.filter((e) => e.end_year !== null));
    job.end_year = job.start_year - rng.int(1, 2);
    it.meta.contradiction = 'end_before_start';
  });
}

function assignNames(items) {
  const rng = makeRng('names');
  const people = [];
  ['male', 'female'].forEach((gender) => C.NAMES[gender].forEach((first) => C.NAMES.surnames.forEach((last) => {
    people.push(`${first} ${gender === 'male' ? last : `${last}а`}`);
  })));
  const names = rng.shuffle(people);
  const order = rng.shuffle(items);
  const paired = new Set();
  let group = 0;
  for (let i = 0; i < order.length && group < N_NAMESAKE_PAIRS; i += 1) {
    if (paired.has(order[i])) continue;
    const a = order[i];
    // a namesake has a different career: another role, and for half of the pairs another domain
    const b = order.find((c) => c !== a && !paired.has(c) && c.meta.role_category !== a.meta.role_category
      && (group % 2 === 0 ? c.meta.domain !== a.meta.domain : true));
    if (!b) continue;
    group += 1;
    const label = `n${String(group).padStart(2, '0')}`;
    const name = names.pop();
    [a, b].forEach((it) => { it.meta.display_name = name; it.meta.namesake_group = label; paired.add(it); });
  }
  if (group !== N_NAMESAKE_PAIRS) throw new Error(`only ${group} namesake pairs`);
  items.forEach((it) => { if (!it.meta.display_name) it.meta.display_name = names.pop(); });
}

// ---------------------------------------------------------------- report

function countBy(list, key) {
  const out = {};
  list.forEach((x) => { const k = typeof key === 'function' ? key(x) : x[key]; out[k] = (out[k] || 0) + 1; });
  return out;
}

function main() {
  checkCatalog();
  const vacSet = vacancyNgrams();
  const vacTexts = {};
  readJsonl(path.join(ROOT, 'data/vacancies.jsonl')).forEach(({ value }) => { vacTexts[value.id] = value.text; });
  PARA_FORMS = buildVacancyForms(vacTexts);
  const vacMeta = {};
  readJsonl(path.join(ROOT, 'data/vacancies_meta.jsonl')).forEach(({ value }) => { vacMeta[value.id] = value; });
  Object.keys(C.VACANCY_TARGETS).forEach((id) => {
    if (!vacMeta[id] || !BAND[vacMeta[id].grade]) throw new Error(`${id}: no grade in data/vacancies_meta.jsonl`);
  });

  const slots = buildPlan();
  if (slots.length !== TOTAL) throw new Error(`plan has ${slots.length} profiles, expected ${TOTAL}`);
  assignSubsets(slots);

  let redraws = 0;
  let leakRedraws = 0;
  const redrawNgrams = new Set();
  const generators = { paraphrase: generateParaphrase, lexical_trap: generateTrap };
  const items = slots.map((slot) => {
    const generate = generators[slot.type] || generateOne;
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      const result = generate(slot, attempt, vacMeta, vacSet);
      if (!result.retry) return result;
      redraws += 1;
      if (result.leaks) leakRedraws += 1;
      result.retry.forEach((g) => redrawNgrams.add(g));
    }
    throw new Error(`${slot.key}: no attempt passed the 6-word and forbidden-term checks`);
  });
  addContradictions(items);

  // Lexical overlap with the target vacancy, for the analysis of special types.
  const vacStems = {};
  readJsonl(path.join(ROOT, 'data/vacancies.jsonl')).forEach(({ value }) => { vacStems[value.id] = stems(value.text); });
  items.forEach((it) => { it.meta.lexical_overlap = it.meta.target_vacancy ? lexicalOverlap(it.profile, vacStems[it.meta.target_vacancy]) : null; });
  // A lexical trap must share about as many words with the vacancy as the
  // strong profiles do (at least TRAP_MIN_SHARE of their mean).
  const weakTraps = Object.keys(C.VACANCY_TARGETS).map((vid) => {
    const of = (type) => items.filter((it) => it.meta.type === type && it.meta.target_vacancy === vid).map((it) => it.meta.lexical_overlap);
    const strong = of('strong').reduce((s, x) => s + x, 0) / 3;
    return { vid, strong, trap: of('lexical_trap')[0] };
  }).filter((r) => r.trap < TRAP_MIN_SHARE * r.strong);
  if (weakTraps.length) throw new Error(`lexical traps with too few shared words: ${weakTraps.map((r) => `${r.vid} ${r.trap} vs strong ${r.strong.toFixed(1)}`).join('; ')}`);
  assignNames(items);

  makeRng('ids').shuffle(items).forEach((it, i) => {
    const id = `p${String(i + 1).padStart(3, '0')}`;
    it.profile.id = id;
    it.meta.id = id;
  });
  items.sort((a, b) => a.profile.id.localeCompare(b.profile.id));

  writeJsonl(OUT_FILE, items.map((it) => it.profile));
  writeJsonl(META_FILE, items.map((it) => it.meta));

  // Checks on the written files.
  const profiles = validateAll(readJsonl(OUT_FILE), validateProfile, path.relative(ROOT, OUT_FILE));
  const metas = readJsonl(META_FILE).map((r) => r.value);
  const finalHits = profiles.flatMap((p) => ngramHits(profileStrings(p), vacSet).map((g) => `${p.id}: ${g}`));
  if (finalHits.length) throw new Error(`6-word overlaps left:\n${finalHits.join('\n')}`);
  const bankStrings = Object.values(BANK.categories).flatMap((c) => [...c.experience, ...c.summary])
    .flatMap((t) => t.split(/\{[^}]+\}/));
  const bankHits = ngramHits(bankStrings, vacSet);
  if (bankHits.length) throw new Error(`phrase bank shares 6 words with vacancies: ${bankHits.join('; ')}`);
  const specialStrings = [...Object.values(S.PARAPHRASES).flatMap((p) => [...p.alt, ...p.tasks]), ...Object.values(S.LEXICAL_TRAPS).flatMap((t) => t.phrases)];
  const specialHits = ngramHits(specialStrings, vacSet);
  if (specialHits.length) throw new Error(`paraphrases or trap phrases share 6 words with vacancies: ${specialHits.join('; ')}`);
  profiles.forEach((p, i) => {
    const m = metas[i];
    if (p.lomo_level !== 2) throw new Error(`${p.id}: lomo_level ${p.lomo_level}`);
    if (m.contradiction !== 'senior_one_year' && !gradeMatchesYears(p.grade, m.years_experience)) throw new Error(`${p.id}: grade ${p.grade} vs ${m.years_experience} years`);
    if (SERVICE_WORDS.test(JSON.stringify(p))) throw new Error(`${p.id}: profile text reveals the intent`);
    if (m.type === 'paraphrase') {
      const t = C.VACANCY_TARGETS[m.target_vacancy];
      const check = paraphraseCheck(m.target_vacancy);
      const named = check.named(profileText(p));
      if (named.length) throw new Error(`${p.id}: paraphrase names mandatory skills as the vacancy does: ${named.join(', ')}`);
      const riddles = check.riddles(profileText(p));
      if (riddles.length) throw new Error(`${p.id}: paraphrase uses a riddle instead of a name: ${riddles.join(', ')}`);
      if (Object.keys(m.paraphrased).length !== t.must.length) throw new Error(`${p.id}: not every mandatory skill is paraphrased`);
    }
    if (m.type === 'lexical_trap') {
      const found = TM.findTerms(profileText(p), uniq(m.lacks.flatMap(variantsOf)).map(TM.compileTerm));
      if (found.length) throw new Error(`${p.id}: lexical trap mentions what it lacks: ${found.join(', ')}`);
    }
  });
  const problems = wordProblems(profiles);
  if (problems.length) throw new Error(`word check failed:\n${problems.join('\n')}`);

  const pairs = profiles.length * Object.keys(C.VACANCY_TARGETS).length;
  process.stdout.write(`wrote ${path.relative(ROOT, OUT_FILE)} and ${path.relative(ROOT, META_FILE)}: ${profiles.length} profiles (seed ${SEED})\n`);
  process.stdout.write(`schema: OK (harness/lib/schema.js)\n`);
  process.stdout.write(`6-word check: ${vacSet.size} distinct 6-word sequences in 30 vacancy texts (raw + cleaned); ` +
    `${profiles.length} profiles, 0 matches; phrase bank, paraphrases and trap phrases, 0 matches; ` +
    `${redraws} redraw(s) during generation (${leakRedraws} for a forbidden term)` +
    `${redrawNgrams.size ? ` (avoided: ${Array.from(redrawNgrams).join(' | ')})` : ''}\n`);
  process.stdout.write(`word check: ${profiles.length} profiles, 0 unknown, glued or cut words\n`);
  const overlap = {};
  metas.filter((m) => m.lexical_overlap !== null).forEach((m) => { (overlap[m.type] = overlap[m.type] || []).push(m.lexical_overlap); });
  process.stdout.write(`lexical overlap with the target vacancy (mean shared stems): ${Object.entries(overlap)
    .map(([t, v]) => `${t} ${(v.reduce((s, x) => s + x, 0) / v.length).toFixed(1)}`).join(', ')}\n`);
  process.stdout.write(`pairs ranked by the harness: ${pairs} (every profile for every vacancy)\n`);
  process.stdout.write(`type: ${JSON.stringify(countBy(metas, 'type'))}\n`);
  process.stdout.write(`grade: ${JSON.stringify(countBy(profiles, 'grade'))}\n`);
  process.stdout.write(`domain: ${JSON.stringify(countBy(metas, 'domain'))}\n`);
  process.stdout.write(`incomplete: ${JSON.stringify(countBy(metas.filter((m) => m.incomplete), 'incomplete'))}\n`);
  process.stdout.write(`contradiction: ${JSON.stringify(countBy(metas.filter((m) => m.contradiction), 'contradiction'))}\n`);
  process.stdout.write(`namesake pairs: ${new Set(metas.filter((m) => m.namesake_group).map((m) => m.namesake_group)).size}; ` +
    `hyphen titles: ${metas.filter((m) => m.hyphen_title).length}; ` +
    `skills only in experience: ${metas.filter((m) => m.skills_only_in_experience.length).length}; ` +
    `with education: ${metas.filter((m) => m.has_education).length}\n`);
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`error: ${error.message}\n`);
    process.exit(1);
  }
}
