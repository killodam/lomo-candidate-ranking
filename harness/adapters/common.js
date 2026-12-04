'use strict';

// Options passed to the engine. They switch off its hard filters
// (see docs/HARNESS.md, section 5 "Hard filters"):
// - verifiedOnly / activeOnly: false;
// - format: empty, so no format filter;
// - grade: empty, so the engine falls back to detecting the grade from the
//   vacancy text (grade is a score multiplier, not a filter);
// - salary: switched off through the candidate rows (salary_expectations is
//   always empty, see harness/lib/lomo_row.js).
const HARD_FILTERS_OFF = Object.freeze({
  grade: '',
  format: '',
  verifiedOnly: false,
  activeOnly: false,
});

function toRankedOutput(fullItems) {
  return fullItems.map((item, index) => ({ profile_id: item.id, score: item.score, rank: index + 1 }));
}

module.exports = { HARD_FILTERS_OFF, toRankedOutput };
