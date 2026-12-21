const SYNONYMS = {
  js: 'javascript',
  ts: 'typescript',
  py: 'python',
  'c++': 'cpp',
  'c#': 'csharp',
  '.net': 'dotnet',
  net: 'dotnet',
  golang: 'go',
  reactjs: 'react',
  'node.js': 'nodejs',
  nextjs: 'nextjs',
  'next.js': 'nextjs',
  postgres: 'postgresql',
  postgresql: 'postgresql',
  mongo: 'mongodb',
  k8s: 'kubernetes',
  qa: 'testing',
  sdet: 'testing',
  ml: 'machine_learning',
  ai: 'ai',
  ии: 'ai',
  аи: 'ai',
  реакт: 'react',
  питон: 'python',
  джаваскрипт: 'javascript',
  тайпскрипт: 'typescript',
  нода: 'nodejs',
  гит: 'git',
  докер: 'docker',
  кубер: 'kubernetes',
  к8с: 'kubernetes',
  постгрес: 'postgresql',
  бэкенд: 'backend',
  бекенд: 'backend',
  фронтенд: 'frontend',
  фуллстек: 'fullstack',
  фулл: 'fullstack',
  джун: 'junior',
  джуниор: 'junior',
  мидл: 'middle',
  синьор: 'senior',
  сеньор: 'senior',
  тимлид: 'lead',
  удаленно: 'remote',
  удалённо: 'remote',
  удаленка: 'remote',
  офис: 'office',
  гибрид: 'hybrid',
  бухгалтер: 'бухгалтерия',
  бухгалтерия: 'бухгалтерия',
  бухучет: 'бухгалтерия',
  финансист: 'финансы',
  финансовый: 'финансы',
  финансы: 'финансы',
  мсфо: 'ifrs',
  рсбу: 'gaap',
  налоговый: 'налоги',
  налоги: 'налоги',
  аудитор: 'аудит',
  аудит: 'аудит',
  экономист: 'экономика',
  экономика: 'экономика',
  бюджетирование: 'бюджет',
  рекрутер: 'рекрутинг',
  рекрутинг: 'рекрутинг',
  маркетолог: 'маркетинг',
  маркетинг: 'маркетинг',
  юрист: 'право',
  юридический: 'право',
};

const IMPLIED = {
  react: ['javascript', 'html', 'css'],
  vue: ['javascript', 'html', 'css'],
  angular: ['javascript', 'typescript', 'html', 'css'],
  nextjs: ['react', 'javascript', 'nodejs'],
  nodejs: ['javascript', 'backend'],
  express: ['nodejs', 'javascript'],
  nestjs: ['nodejs', 'typescript'],
  django: ['python', 'backend'],
  flask: ['python', 'backend'],
  fastapi: ['python', 'backend'],
  postgresql: ['sql', 'database'],
  mongodb: ['database'],
  kubernetes: ['docker', 'devops'],
  terraform: ['devops'],
  бухгалтерия: ['финансы'],
  ifrs: ['финансы', 'отчетность'],
  аудит: ['финансы', 'отчетность'],
};

const CLUSTERS = {
  frontend: ['frontend', 'react', 'vue', 'angular', 'javascript', 'typescript', 'html', 'css', 'nextjs'],
  backend: ['backend', 'nodejs', 'python', 'java', 'go', 'ruby', 'php', 'django', 'flask', 'fastapi', 'nestjs', 'express'],
  data: ['data', 'python', 'sql', 'machine_learning', 'ai', 'pandas', 'spark', 'tableau', 'powerbi'],
  devops: ['devops', 'docker', 'kubernetes', 'terraform', 'linux', 'cicd', 'aws', 'gcp', 'azure'],
  finance: ['финансы', 'бухгалтерия', 'налоги', 'аудит', 'ifrs', 'gaap', '1c', 'бюджет', 'отчетность'],
  hr: ['hr', 'рекрутинг', 'кадры', 'адаптация'],
  marketing: ['маркетинг', 'seo', 'smm', 'контент', 'реклама'],
  legal: ['право', 'договор', 'суд', 'арбитраж'],
};

const SKILL_TOKENS = Object.keys(CLUSTERS).reduce((acc, name) => {
  CLUSTERS[name].forEach((token) => { acc[token] = true; });
  return acc;
}, {});

const STOP_WORDS = new Set([
  'и', 'в', 'на', 'с', 'по', 'к', 'для', 'от', 'что', 'как', 'при', 'это',
  'ищем', 'опыт', 'работы', 'лет', 'знание', 'умение', 'команда', 'команде',
  'задачи', 'требования', 'обязанности', 'требуется', 'ожидаем', 'будет',
  'мы', 'вы', 'или', 'но', 'а', 'за', 'из', 'без', 'через', 'год', 'года',
  'желательно', 'готовность', 'работать', 'компания', 'проект', 'разработка',
]);

const GRADES = ['intern', 'junior', 'middle', 'senior', 'lead'];

const DISPLAY_NAMES = {
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  python: 'Python',
  react: 'React',
  nodejs: 'Node.js',
  postgresql: 'PostgreSQL',
  docker: 'Docker',
  kubernetes: 'Kubernetes',
  ifrs: 'МСФО',
  gaap: 'РСБУ',
  бухгалтерия: 'Бухгалтерия',
  финансы: 'Финансы',
  аудит: 'Аудит',
  налоги: 'Налоги',
  бюджет: 'Бюджетирование',
  рекрутинг: 'Рекрутинг',
  маркетинг: 'Маркетинг',
  право: 'Право',
};

function displayToken(token) {
  return DISPLAY_NAMES[token] || token;
}

function normalizeToken(raw) {
  const lowered = String(raw || '')
    .toLowerCase()
    .replace(/c\+\+/g, 'cpp')
    .replace(/c#/g, 'csharp')
    .replace(/\.net\b/g, 'dotnet')
    .replace(/[^a-zа-яё0-9#.+_-]/g, '');
  return SYNONYMS[lowered] || lowered;
}

function stemRu(word) {
  const suffixes = [
    'ирование', 'ирования', 'ировании', 'ность', 'ности', 'ющий', 'ющего',
    'ений', 'ения', 'ение', 'ный', 'ного', 'ному', 'ных', 'ать', 'ять',
    'ить', 'ами', 'ого', 'его', 'ые', 'ый', 'ая', 'ое', 'ую', 'ей',
    'их', 'ых', 'ам', 'ом', 'ем', 'ах', 'ях', 'ия', 'ие', 'ий',
  ];
  const value = String(word || '').toLowerCase();
  if (value.length < 5) return value;
  for (let i = 0; i < suffixes.length; i += 1) {
    const suffix = suffixes[i];
    if (value.length > suffix.length + 3 && value.endsWith(suffix)) {
      return value.slice(0, value.length - suffix.length);
    }
  }
  return value;
}

// ---- v1-fixtok: begin of the changed block --------------------------------
// This file is engines/backend_deterministic_v1.js with two changes: this
// block replaces the function tokenize (v1:172-187), and engineVersion is
// 'backend-deterministic-v1-fixtok'. The dictionaries, the weights and the
// scoring are the same text as in v1; harness/selftest.js checks this.
//
// The v1 tokenizer replaces "." and "#" with spaces before the synonym lookup,
// so "C#" becomes "c" (dropped as too short), "F#" becomes "f", and "Node.js"
// becomes "node" + "js"; the SYNONYMS entries 'c#', 'node.js' and 'next.js'
// are never reached. It keeps the hyphen, so "Python-разработчик" is one token
// that does not match "python". "1С" typed with a Cyrillic "С" gives "1с",
// which does not match "1c" (Latin) in CLUSTERS.finance. The fixed tokenizer:
// 1. turns C++, C#, F# (also with a Cyrillic "С", as in v05) and .NET into
//    cpp, csharp, fsharp, dotnet before the punctuation is removed, and "1С"
//    with a Cyrillic "С" into 1c, the spelling of the finance cluster;
// 2. turns "<name>.js" and "<name>js" into one token (jsToken);
// 3. splits words at hyphens into separate tokens.

// Is the token a key or a value of one of the dictionaries above? Only read
// to choose the spelling of "<name>.js"; the dictionaries are not changed.
function isDictionaryToken(token) {
  if (Object.prototype.hasOwnProperty.call(SYNONYMS, token)) return true;
  if (Object.prototype.hasOwnProperty.call(IMPLIED, token) || SKILL_TOKENS[token]) return true;
  if (Object.keys(SYNONYMS).some((key) => SYNONYMS[key] === token)) return true;
  return Object.keys(IMPLIED).some((key) => IMPLIED[key].indexOf(token) !== -1);
}

// "Node.js", "node.js", "NodeJS" -> one token, spelled as the dictionaries
// spell it: a SYNONYMS entry for "<name>js" (reactjs -> react, nextjs ->
// nextjs), else "<name>js" if a dictionary has it (nodejs, nestjs), else
// "<name>" if a dictionary has it (vue, express), else "<name>js" (threejs).
function jsToken(name) {
  const joined = name + 'js';
  if (Object.prototype.hasOwnProperty.call(SYNONYMS, joined)) return SYNONYMS[joined];
  if (isDictionaryToken(joined)) return joined;
  if (isDictionaryToken(name)) return name;
  return joined;
}

// Runs on the lower-case text before the punctuation is removed.
function protectTechTerms(text) {
  return text
    .replace(/(^|[^a-zа-яё0-9_])[cс]\+\+/g, '$1 cpp ')
    .replace(/(^|[^a-zа-яё0-9_])[cс]#/g, '$1 csharp ')
    .replace(/(^|[^a-zа-яё0-9_])f#/g, '$1 fsharp ')
    .replace(/\.net(?![a-zа-яё0-9_])/g, ' dotnet ')
    .replace(/(^|[^a-zа-яё0-9_])1с(?![a-zа-яё0-9_])/g, '$1 1c ')
    .replace(/(^|[^a-zа-яё0-9_])([a-z][a-z0-9]*)\.?js(?![a-zа-яё0-9_])/g,
      (match, before, name) => before + ' ' + jsToken(name) + ' ');
}

function tokenize(text) {
  if (!text) return [];
  const tokens = [];
  protectTechTerms(String(text).toLowerCase())
    .replace(/[.,/#!$%^&*;:{}=`~()\n\r]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .forEach((word) => {
      word.split('-').forEach((part) => {
        const normalized = normalizeToken(part);
        if (!normalized || normalized.length < 2 || STOP_WORDS.has(normalized)) return;
        const token = /[а-яё]/.test(normalized) ? stemRu(normalized) : normalized;
        if (token.length >= 2 && !STOP_WORDS.has(token)) tokens.push(token);
      });
    });
  return tokens;
}
// ---- v1-fixtok: end of the changed block ----------------------------------

function parseSkillsField(raw) {
  if (Array.isArray(raw)) return raw.map(String).filter(Boolean);
  if (!raw) return [];
  const value = String(raw);
  if (value.charAt(0) === '{') {
    return value.slice(1, -1).split(',').map((item) => item.trim().replace(/^"|"$/g, '')).filter(Boolean);
  }
  return value.split(/[,;]+/).map((item) => item.trim()).filter(Boolean);
}

function normalizeGrade(value) {
  const normalized = normalizeToken(value);
  if (GRADES.includes(normalized)) return normalized;
  return '';
}

function normalizeFormat(value) {
  const normalized = normalizeToken(value);
  if (normalized === 'remote' || normalized === 'office' || normalized === 'hybrid') return normalized;
  return '';
}

// Candidate work_format is stored as a comma-separated list ("remote,hybrid").
function normalizeFormatList(value) {
  return String(value || '')
    .split(',')
    .map((part) => normalizeFormat(part))
    .filter(Boolean)
    .join(',');
}

function formatListIncludes(formatList, format) {
  if (!formatList || !format) return false;
  return formatList.split(',').indexOf(format) !== -1;
}

function parseSalary(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const normalized = String(value || '').toLowerCase().replace(/\s/g, '');
  const match = normalized.match(/(\d{2,7})/);
  if (!match) return 0;
  let salary = Number(match[1]);
  if (salary > 0 && salary < 1000) salary *= 1000;
  return salary;
}

function extractMaxSalary(text) {
  const normalized = String(text || '').toLowerCase().replace(/[\s,]/g, '');
  const patterns = [
    /до(\d{2,3})[кk]/,
    /до(\d{4,7})/,
    /бюджет(\d{2,3})[кk]/,
    /бюджет(\d{4,7})/,
    /зарплат[^\d]*(\d{4,7})/,
    /(\d{2,3})[кk](?:руб|₽|$|\s|$)/,
  ];
  for (let i = 0; i < patterns.length; i += 1) {
    const match = normalized.match(patterns[i]);
    if (!match) continue;
    let amount = Number(match[1]);
    if (amount > 0 && amount < 2000) amount *= 1000;
    if (amount >= 10000 && amount <= 10000000) return amount;
  }
  return 0;
}

function detectGradeFromText(text) {
  const value = String(text || '').toLowerCase();
  if (/тимлид|team[\s-]?lead|tech[\s-]?lead|lead\b/.test(value)) return 'lead';
  if (/senior|сеньор|сениор|синьор/.test(value)) return 'senior';
  if (/middle|мидл/.test(value)) return 'middle';
  if (/junior|джуниор|джун/.test(value)) return 'junior';
  if (/\bintern\b|стажер|стажёр|практикант/.test(value)) return 'intern';
  return '';
}

function expandImplied(tokens) {
  const map = {};
  tokens.forEach((token) => { map[token] = Math.max(map[token] || 0, 1); });
  tokens.forEach((token) => {
    const implied = IMPLIED[token] || [];
    implied.forEach((item) => {
      const impliedToken = tokenize(item)[0];
      if (impliedToken) map[impliedToken] = Math.max(map[impliedToken] || 0, 0.6);
    });
  });
  return map;
}

function weightedTfFromMap(weightMap) {
  const tf = {};
  let total = 0;
  Object.keys(weightMap).forEach((token) => {
    const weight = weightMap[token] * (SKILL_TOKENS[token] ? 2.5 : 1);
    tf[token] = (tf[token] || 0) + weight;
    total += weight;
  });
  if (total > 0) Object.keys(tf).forEach((token) => { tf[token] /= total; });
  return tf;
}

function cosineSimilarity(a, b) {
  const all = {};
  let dot = 0;
  let normA = 0;
  let normB = 0;
  Object.keys(a).forEach((token) => { all[token] = true; });
  Object.keys(b).forEach((token) => { all[token] = true; });
  Object.keys(all).forEach((token) => {
    const av = a[token] || 0;
    const bv = b[token] || 0;
    dot += av * bv;
    normA += av * av;
    normB += bv * bv;
  });
  return normA && normB ? dot / (Math.sqrt(normA) * Math.sqrt(normB)) : 0;
}

function gradeMultiplier(jobGrade, candidateGrade) {
  if (!jobGrade || !candidateGrade) return 1;
  const jobIndex = GRADES.indexOf(jobGrade);
  const candidateIndex = GRADES.indexOf(candidateGrade);
  if (jobIndex < 0 || candidateIndex < 0) return 1;
  const diff = Math.abs(jobIndex - candidateIndex);
  if (diff === 0) return 1.25;
  if (diff === 1) return 1.05;
  if (diff === 2) return 0.85;
  return 0.65;
}

function detectDomains(tokens) {
  const scores = {};
  Object.keys(CLUSTERS).forEach((domain) => {
    let hits = 0;
    tokens.forEach((token) => {
      if (CLUSTERS[domain].includes(token)) hits += 1;
    });
    if (hits) scores[domain] = hits;
  });
  return scores;
}

function normalizeCandidate(row) {
  const statuses = [row.edu_status, row.work_status, row.course_status, row.pass_status, row.cv_status];
  // verification_level — количество проверенных категорий (бонус к скору);
  // lomo_level — кумулятивный уровень бейджа (email → личность → опыт/образование),
  // от него считается is_verified для фильтра «только верифицированные».
  const verificationLevel = statuses.filter((status) => status === 'verified').length;
  const lomoLevel = row.lomo_level !== undefined ? Number(row.lomo_level) || 0 : (verificationLevel > 0 ? 1 : 0);
  const workExp = Array.isArray(row.work_exp) ? row.work_exp : [];
  return Object.assign({}, row, {
    skills: parseSkillsField(row.skills),
    grade: normalizeGrade(row.grade),
    work_format: normalizeFormatList(row.work_format),
    salary_expectations_num: parseSalary(row.salary_expectations),
    is_verified: lomoLevel >= 1,
    verification_level: verificationLevel,
    lomo_level: lomoLevel,
    user_id: row.id,
    _work_exp_text: workExp.map((item) => [item.role, item.company, item.desc].filter(Boolean).join(' ')).join(' '),
  });
}

function candidateText(candidate) {
  return [
    candidate.full_name,
    candidate.job_title,
    candidate.current_job,
    candidate.skills.join(' '),
    candidate.about,
    candidate.vacancies,
    candidate.location,
    candidate.grade,
    candidate.work_format,
    candidate.edu_place,
    candidate._work_exp_text,
  ].filter(Boolean).join(' ');
}

function scoreCandidate(context, candidate) {
  if (context.verifiedOnly && !candidate.is_verified) return null;
  if (context.activeOnly && !candidate.looking_for_work) return null;
  if (context.format && candidate.work_format && !formatListIncludes(candidate.work_format, context.format)) return null;
  if (context.salaryBudget && candidate.salary_expectations_num > context.salaryBudget * 1.2) return null;

  const candidateTokens = tokenize(candidateText(candidate));
  const candidateMap = expandImplied(candidateTokens);
  const candidateTf = weightedTfFromMap(candidateMap);
  const candidateTokenList = Object.keys(candidateMap);
  const similarity = cosineSimilarity(context.jobTf, candidateTf);

  let rawScore = similarity * gradeMultiplier(context.grade, candidate.grade) * 100;

  if (context.salaryBudget && candidate.salary_expectations_num > context.salaryBudget) {
    const overPct = (candidate.salary_expectations_num - context.salaryBudget) / context.salaryBudget;
    rawScore -= Math.min(overPct * 20, 15);
  }

  let domainBonus = 0;
  Object.keys(context.jobDomains).forEach((domain) => {
    let hits = 0;
    candidateTokenList.forEach((token) => {
      if (CLUSTERS[domain].includes(token)) hits += 1;
    });
    domainBonus = Math.max(domainBonus, Math.min((hits / 3) * 8, 12));
  });

  const verificationBonus = candidate.verification_level >= 3 ? 12 : candidate.verification_level === 2 ? 8 : candidate.verification_level === 1 ? 4 : 0;
  const activeBonus = candidate.looking_for_work ? 4 : 0;
  rawScore = Math.max(0, rawScore + Math.min(domainBonus + verificationBonus + activeBonus, 25));

  const overlap = [];
  context.jobTokens.forEach((token) => {
    if (candidateMap[token] >= 1 && SKILL_TOKENS[token] && !overlap.includes(token)) overlap.push(token);
  });

  const reasons = [];
  if (overlap.length) reasons.push('Совпали навыки: ' + overlap.slice(0, 4).map(displayToken).join(', '));
  if (context.grade && candidate.grade && context.grade === candidate.grade) reasons.push('Грейд совпадает');
  if (context.format && formatListIncludes(candidate.work_format, context.format)) reasons.push('Формат работы совпадает');
  if (candidate.is_verified) reasons.push('Есть проверенные документы: ' + candidate.verification_level);
  if (candidate.looking_for_work) reasons.push('Активно ищет работу');

  return {
    candidate,
    rawScore,
    score: 0,
    overlap: overlap.slice(0, 6),
    reasons: reasons.slice(0, 4),
  };
}

function publicCandidate(candidate) {
  return {
    id: candidate.id,
    user_id: candidate.user_id || candidate.id,
    public_id: candidate.public_id,
    full_name: candidate.full_name,
    location: candidate.location,
    about: candidate.about,
    edu_place: candidate.edu_place,
    edu_year: candidate.edu_year,
    vacancies: candidate.vacancies,
    salary_expectations: candidate.salary_expectations,
    looking_for_work: candidate.looking_for_work,
    avatar_url: candidate.avatar_url,
    current_job: candidate.current_job,
    job_title: candidate.job_title,
    skills: candidate.skills,
    grade: candidate.grade,
    work_format: candidate.work_format,
    is_verified: candidate.is_verified,
    verification_level: candidate.verification_level,
    lomo_level: candidate.lomo_level,
  };
}

function normalizeScores(results) {
  if (!results.length) return results;
  const maxRaw = Math.max(results[0].rawScore, 1);
  const topTarget = maxRaw >= 60 ? 99 : maxRaw >= 40 ? 92 : maxRaw >= 20 ? 84 : 74;
  const scale = topTarget / maxRaw;
  results.forEach((result) => {
    result.score = Math.max(1, Math.min(99, Math.round(result.rawScore * scale)));
  });
  return results;
}

function matchCandidates(jobText, opts, rows) {
  const options = opts || {};
  const text = String(jobText || '').trim();
  const jobTokens = tokenize(text);
  const jobMap = expandImplied(jobTokens);
  const context = {
    jobTokens,
    jobTf: weightedTfFromMap(jobMap),
    jobDomains: detectDomains(jobTokens),
    grade: normalizeGrade(options.grade) || detectGradeFromText(text),
    format: normalizeFormat(options.format),
    verifiedOnly: options.verifiedOnly !== false,
    activeOnly: options.activeOnly === true,
    salaryBudget: extractMaxSalary(text),
  };

  const results = (rows || [])
    .map(normalizeCandidate)
    .map((candidate) => scoreCandidate(context, candidate))
    .filter(Boolean)
    .sort((a, b) => b.rawScore - a.rawScore)
    .slice(0, Math.max(1, Math.min(Number(options.maxResults) || 20, 40)));

  normalizeScores(results);

  return {
    engineVersion: 'backend-deterministic-v1-fixtok',
    criteria: {
      grade: context.grade,
      format: context.format,
      verifiedOnly: context.verifiedOnly,
      activeOnly: context.activeOnly,
      salaryBudget: context.salaryBudget,
      tokens: jobTokens.slice(0, 20),
      domains: Object.keys(context.jobDomains),
    },
    results: results
      .filter((result) => result.score > 5 || results.length <= 3)
      .map((result) => ({
        score: result.score,
        rawScore: Number(result.rawScore.toFixed(3)),
        overlap: result.overlap,
        reasons: result.reasons,
        candidate: publicCandidate(result.candidate),
      })),
  };
}

module.exports = {
  matchCandidates,
  tokenize,
  detectGradeFromText,
  extractMaxSalary,
};
