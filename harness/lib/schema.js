'use strict';

// Validation of the common data format described in docs/DATA_SCHEMA.md.
// The harness refuses to run on invalid input instead of guessing.

const DOMAINS = ['it', 'finance'];
const GRADES = ['intern', 'junior', 'middle', 'senior', 'lead'];
const FORMAT_RE = /^(remote|office|hybrid)(,(remote|office|hybrid))*$/;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isIntOrNull(value) {
  return value === null || Number.isInteger(value);
}

function requireKeys(obj, keys, where, errors) {
  keys.forEach((key) => {
    if (!Object.prototype.hasOwnProperty.call(obj, key)) errors.push(`${where}: missing field "${key}"`);
  });
}

function validateVacancy(v, where) {
  const errors = [];
  if (!isPlainObject(v)) return [`${where}: record must be an object`];
  requireKeys(v, ['id', 'title', 'domain', 'text', 'source_url'], where, errors);
  if (typeof v.id !== 'string' || !v.id) errors.push(`${where}: id must be a non-empty string`);
  if (typeof v.title !== 'string') errors.push(`${where}: title must be a string`);
  if (!DOMAINS.includes(v.domain)) errors.push(`${where}: domain must be one of ${DOMAINS.join(', ')}`);
  if (typeof v.text !== 'string' || !v.text.trim()) errors.push(`${where}: text must be a non-empty string`);
  if (v.source_url !== null && typeof v.source_url !== 'string') errors.push(`${where}: source_url must be a string or null`);
  return errors;
}

function validateProfile(p, where) {
  const errors = [];
  if (!isPlainObject(p)) return [`${where}: record must be an object`];
  requireKeys(p, ['id', 'title', 'grade', 'format', 'salary_rub', 'lomo_level', 'skills', 'experience', 'education', 'summary'], where, errors);
  if (typeof p.id !== 'string' || !p.id) errors.push(`${where}: id must be a non-empty string`);
  if (typeof p.title !== 'string') errors.push(`${where}: title must be a string`);
  if (p.grade !== null && !GRADES.includes(p.grade)) errors.push(`${where}: grade must be null or one of ${GRADES.join(', ')}`);
  if (p.format !== null && (typeof p.format !== 'string' || !FORMAT_RE.test(p.format))) {
    errors.push(`${where}: format must be null or a comma-separated list of remote|office|hybrid without spaces`);
  }
  if (p.salary_rub !== null && !(Number.isInteger(p.salary_rub) && p.salary_rub >= 0)) {
    errors.push(`${where}: salary_rub must be null or a non-negative integer`);
  }
  if (!(Number.isInteger(p.lomo_level) && p.lomo_level >= 0 && p.lomo_level <= 3)) {
    errors.push(`${where}: lomo_level must be an integer 0..3`);
  }
  if (!Array.isArray(p.skills)) {
    errors.push(`${where}: skills must be an array`);
  } else {
    p.skills.forEach((skill, i) => {
      if (typeof skill !== 'string' || !skill.trim()) errors.push(`${where}: skills[${i}] must be a non-empty string`);
      // v1 receives skills as one comma-separated string; a comma or
      // semicolon inside a skill would be split by the engine.
      else if (/[,;]/.test(skill)) errors.push(`${where}: skills[${i}] must not contain "," or ";"`);
    });
  }
  if (!Array.isArray(p.experience)) {
    errors.push(`${where}: experience must be an array`);
  } else {
    p.experience.forEach((e, i) => {
      const at = `${where}: experience[${i}]`;
      if (!isPlainObject(e)) { errors.push(`${at} must be an object`); return; }
      requireKeys(e, ['company', 'role', 'start_year', 'end_year', 'description'], at, errors);
      ['company', 'role', 'description'].forEach((key) => {
        if (typeof e[key] !== 'string') errors.push(`${at}.${key} must be a string`);
      });
      if (!isIntOrNull(e.start_year)) errors.push(`${at}.start_year must be an integer or null`);
      if (!isIntOrNull(e.end_year)) errors.push(`${at}.end_year must be an integer or null (null = current job)`);
    });
  }
  if (!Array.isArray(p.education)) {
    errors.push(`${where}: education must be an array`);
  } else {
    p.education.forEach((e, i) => {
      const at = `${where}: education[${i}]`;
      if (!isPlainObject(e)) { errors.push(`${at} must be an object`); return; }
      requireKeys(e, ['university', 'program', 'degree'], at, errors);
      if (typeof e.university !== 'string') errors.push(`${at}.university must be a string`);
      if (typeof e.program !== 'string') errors.push(`${at}.program must be a string`);
      if (e.degree !== null && typeof e.degree !== 'string') errors.push(`${at}.degree must be a string or null`);
    });
  }
  if (typeof p.summary !== 'string') errors.push(`${where}: summary must be a string`);
  return errors;
}

function validateAll(records, validator, file) {
  const errors = [];
  const seen = new Map();
  records.forEach(({ line, value }) => {
    const where = `${file}:${line}`;
    errors.push(...validator(value, where));
    if (value && typeof value.id === 'string') {
      if (seen.has(value.id)) errors.push(`${where}: duplicate id "${value.id}" (first at line ${seen.get(value.id)})`);
      else seen.set(value.id, line);
    }
  });
  if (errors.length) {
    const shown = errors.slice(0, 50).join('\n');
    const more = errors.length > 50 ? `\n... and ${errors.length - 50} more` : '';
    throw new Error(`Invalid data:\n${shown}${more}`);
  }
  return records.map((record) => record.value);
}

module.exports = { validateVacancy, validateProfile, validateAll, GRADES, DOMAINS };
