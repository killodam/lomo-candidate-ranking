'use strict';

// Converts the common format (docs/DATA_SCHEMA.md) into the input of the v1
// engine: a candidate row with the fields v1 reads (normalizeCandidate,
// v1:331-350, and candidateText, v1:352-366) and a vacancy query string.
//
// See docs/DATA_SCHEMA.md, section 4, for the field-by-field mapping and the
// reasons behind each choice.

const STATUS_FIELDS = ['edu_status', 'work_status', 'course_status', 'pass_status', 'cv_status'];

// Minimal document statuses consistent with a cumulative verification level:
// level 2 needs a verified identity document, level 3 additionally a verified
// experience/education document. The common format has no per-document
// statuses, so this mapping is an explicit harness assumption (documented in
// docs/DATA_SCHEMA.md, section 4).
function statusesFromLomoLevel(level) {
  const statuses = {};
  STATUS_FIELDS.forEach((field) => { statuses[field] = null; });
  if (level >= 2) statuses.pass_status = 'verified';
  if (level >= 3) statuses.work_status = 'verified';
  return statuses;
}

function formatPeriod(entry) {
  const start = entry.start_year === null ? '' : String(entry.start_year);
  const end = entry.end_year === null ? 'н.в.' : String(entry.end_year);
  return start + '–' + end;
}

function toLomoRow(profile) {
  const current = profile.experience.find((entry) => entry.end_year === null);
  return Object.assign({
    id: profile.id,
    public_id: profile.id,
    full_name: '',
    location: '',
    about: profile.summary,
    edu_place: profile.education.length ? profile.education[0].university : '',
    edu_year: '',
    vacancies: '',
    // Left empty on purpose: this is how the harness switches off the salary
    // hard filter (v1 cannot switch it off any other way).
    salary_expectations: '',
    looking_for_work: false,
    avatar_url: '',
    current_job: current ? current.company : '',
    job_title: profile.title,
    work_exp: profile.experience.map((entry) => ({
      company: entry.company,
      role: entry.role,
      period: formatPeriod(entry),
      desc: entry.description,
    })),
    skills: profile.skills.join(', '),
    grade: profile.grade || '',
    work_format: profile.format || '',
    updated_at: null,
    lomo_level: profile.lomo_level,
  }, statusesFromLomoLevel(profile.lomo_level));
}

// The engine takes one free-text query string. Only `text` is passed;
// `title`, `domain` and `source_url` are metadata.
function vacancyQuery(vacancy) {
  return vacancy.text;
}

module.exports = { toLomoRow, vacancyQuery, statusesFromLomoLevel };
