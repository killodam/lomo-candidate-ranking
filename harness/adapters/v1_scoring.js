'use strict';

// Internal functions of engines/backend_deterministic_v1.js that the harness
// needs to rank ALL profiles, and the two steps of the engine's ranking
// function rebuilt from them. Used by the v1 adapter and by
// analysis/v1_explain.js.

const SCORING_INTERNALS = [
  'tokenize', 'expandImplied', 'weightedTfFromMap', 'detectDomains',
  'normalizeGrade', 'normalizeFormat', 'detectGradeFromText', 'extractMaxSalary',
  'normalizeCandidate', 'scoreCandidate', 'normalizeScores',
];

// Mirrors v1:459-471. `salaryBudget` is computed by the caller as in v1:470.
function buildContext(I, jobText, options, salaryBudget) {
  const text = String(jobText || '').trim();
  const jobTokens = I.tokenize(text);
  const jobMap = I.expandImplied(jobTokens);
  return {
    jobTokens,
    jobTf: I.weightedTfFromMap(jobMap),
    jobDomains: I.detectDomains(jobTokens),
    grade: I.normalizeGrade(options.grade) || I.detectGradeFromText(text),
    format: I.normalizeFormat(options.format),
    verifiedOnly: options.verifiedOnly !== false,
    activeOnly: options.activeOnly === true,
    salaryBudget,
  };
}

// Scores every row with the engine's own scoreCandidate, sorts by rawScore and
// normalises with the engine's own normalizeScores (v1:473-480).
function scoreAll(I, context, rows, label) {
  const scored = rows.map(I.normalizeCandidate).map((candidate) => I.scoreCandidate(context, candidate));
  if (scored.some((r) => r === null)) throw new Error(`${label}: a hard filter excluded a profile`);
  scored.sort((a, b) => b.rawScore - a.rawScore);
  I.normalizeScores(scored);
  return scored;
}

module.exports = { SCORING_INTERNALS, buildContext, scoreAll };
