// Hybrid matching: rule-based checks (age, gender, labs, inclusion/exclusion)
// + semantic matching (synonyms, hierarchy, token similarity) for conditions & medications.
//
// evaluateMatch(eligibilityCriteria, participantProfile) =>
//   { matchStatus, score, explanation, matchBreakdown:{matched,unmet,unavailable}, matchDetails }
//
// matchStatus: 'eligible' | 'not_eligible' | 'needs_review'
//   not_eligible  -> at least one criterion is unmet
//   needs_review  -> nothing unmet, but some info is unavailable (e.g. test not submitted)
//   eligible      -> everything matched

const {
  normalize, tokenSimilarity, conditionIndex, medicationIndex, canonicalLab, LAB_UNITS
} = require('./medicalOntology');

const FUZZY_THRESHOLD = 0.6;
const round = (n) => Math.round(n * 100) / 100;

// ---------- semantic term matching ----------
function matchTerm(trialTerm, patientTerms, index) {
  const tCanon = index.resolve(trialTerm);
  let best = null;
  let lessSpecific = null;
  for (const p of patientTerms || []) {
    const pCanon = index.resolve(p);
    let hit = null;
    if (tCanon && pCanon) {
      if (tCanon === pCanon) {
        hit = { via: normalize(p) === normalize(trialTerm) ? 'exact' : 'synonym', similarity: 1 };
      } else if (index.ancestors(pCanon).includes(tCanon)) {
        hit = { via: 'hierarchy', similarity: 0.9 };
      } else if (index.ancestors(tCanon).includes(pCanon)) {
        lessSpecific = lessSpecific || p;
      }
    } else {
      const sim = tokenSimilarity(trialTerm, p);
      if (sim >= FUZZY_THRESHOLD) hit = { via: 'fuzzy', similarity: round(sim) };
    }
    if (hit && (!best || hit.similarity > best.similarity)) best = { ...hit, patientTerm: p };
  }
  return { best, lessSpecific, label: tCanon || trialTerm };
}

// ---------- labs ----------
function latestLab(labResults, canonName) {
  return (labResults || [])
    .filter((r) => typeof r.value === 'number' && normalize(canonicalLab(r.testName)) === normalize(canonName))
    .sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0))[0];
}

function compare(value, op, target) {
  switch (op) {
    case '<': return value < target;
    case '<=': return value <= target;
    case '>': return value > target;
    case '>=': return value >= target;
    case '=': return Math.abs(value - target) < 1e-9;
    default: return false;
  }
}

// ---------- main ----------
function evaluateMatch(criteria = {}, profile = {}) {
  const matched = [];
  const unmet = [];
  const unavailable = [];
  const add = (list, type, criterion, reason, extra = {}) => list.push({ type, criterion, reason, ...extra });

  // Age
  if (criteria.minAge != null || criteria.maxAge != null) {
    const label = `Age ${criteria.minAge ?? '—'}–${criteria.maxAge ?? '—'}`;
    if (profile.age == null) {
      add(unavailable, 'age', label, 'Age not provided');
    } else if ((criteria.minAge != null && profile.age < criteria.minAge) ||
               (criteria.maxAge != null && profile.age > criteria.maxAge)) {
      add(unmet, 'age', label, `Age ${profile.age} is outside the allowed range`, { patientValue: String(profile.age) });
    } else {
      add(matched, 'age', label, `Age ${profile.age} is within range`, { patientValue: String(profile.age) });
    }
  }

  // Gender
  if (criteria.gender && criteria.gender !== 'any') {
    const label = `Gender: ${criteria.gender}`;
    if (!profile.gender) add(unavailable, 'gender', label, 'Gender not provided');
    else if (profile.gender === criteria.gender) add(matched, 'gender', label, 'Gender matches', { patientValue: profile.gender });
    else add(unmet, 'gender', label, `Trial is for ${criteria.gender} participants`, { patientValue: profile.gender });
  }

  // Required conditions (semantic)
  for (const term of criteria.requiredConditions || []) {
    const label = `Has condition: ${term}`;
    if (!profile.medicalConditions?.length) { add(unavailable, 'condition', label, 'No medical conditions recorded'); continue; }
    const { best, lessSpecific, label: canon } = matchTerm(term, profile.medicalConditions, conditionIndex);
    if (best) add(matched, 'condition', `Has condition: ${canon}`, `Matched "${best.patientTerm}" (${best.via})`, { via: best.via, patientValue: best.patientTerm });
    else if (lessSpecific) add(unavailable, 'condition', `Has condition: ${canon}`, `Reported "${lessSpecific}" but the specific type is not stated`, { patientValue: lessSpecific });
    else add(unmet, 'condition', `Has condition: ${canon}`, 'Required condition not found in profile');
  }

  // Excluded conditions (semantic)
  for (const term of criteria.excludedConditions || []) {
    const { best, lessSpecific, label: canon } = matchTerm(term, profile.medicalConditions, conditionIndex);
    const label = `No history of: ${canon}`;
    if (best) add(unmet, 'exclusion_condition', label, `Profile lists "${best.patientTerm}" (${best.via})`, { via: best.via, patientValue: best.patientTerm });
    else if (lessSpecific) add(unavailable, 'exclusion_condition', label, `Reported "${lessSpecific}" but the specific type is not stated`, { patientValue: lessSpecific });
    else add(matched, 'exclusion_condition', label, 'Not present in profile');
  }

  // Required medications
  for (const term of criteria.requiredMedications || []) {
    const label = `Takes: ${medicationIndex.resolve(term) || term}`;
    if (!profile.currentMedications?.length) { add(unavailable, 'medication', label, 'No current medications recorded'); continue; }
    const { best } = matchTerm(term, profile.currentMedications, medicationIndex);
    if (best) add(matched, 'medication', label, `Matched "${best.patientTerm}" (${best.via})`, { via: best.via, patientValue: best.patientTerm });
    else add(unmet, 'medication', label, 'Required medication not found in profile');
  }

  // Excluded medications
  for (const term of criteria.excludedMedications || []) {
    const { best, label: canon } = matchTerm(term, profile.currentMedications, medicationIndex);
    const label = `Not taking: ${canon}`;
    if (best) add(unmet, 'exclusion_medication', label, `Profile lists "${best.patientTerm}" (${best.via})`, { via: best.via, patientValue: best.patientTerm });
    else add(matched, 'exclusion_medication', label, 'Not present in profile');
  }

  // Labs
  for (const req of criteria.labRequirements || []) {
    const canon = canonicalLab(req.testName);
    const unit = LAB_UNITS[canon] ? ` ${LAB_UNITS[canon]}` : '';
    const label = `${canon} ${req.operator} ${req.value}${unit}`;
    const res = latestLab(profile.labResults, canon);
    if (!res) {
      add(unavailable, 'lab', label, `${canon} test not submitted`);
    } else if (compare(res.value, req.operator, req.value)) {
      add(matched, 'lab', label, `${canon} is ${res.value}, which satisfies the condition`, { patientValue: String(res.value) });
    } else {
      add(unmet, 'lab', label, `${canon} is ${res.value}, which does not satisfy ${req.operator} ${req.value}`, { patientValue: String(res.value) });
    }
  }

  // Score & status
  const total = matched.length + unmet.length + unavailable.length;
  let score = total ? Math.round((100 * (matched.length + 0.5 * unavailable.length)) / total) : 100;
  if (unmet.length) score = Math.min(score, 49);
  const matchStatus = unmet.length ? 'not_eligible' : unavailable.length ? 'needs_review' : 'eligible';

  const explanation = total
    ? `${matched.length} of ${total} criteria matched, ${unmet.length} unmet, ${unavailable.length} unavailable.`
    : 'This trial has no specific criteria.';

  const matchDetails = [
    ...matched.map((c) => `✔ ${c.criterion} — ${c.reason}`),
    ...unmet.map((c) => `✘ ${c.criterion} — ${c.reason}`),
    ...unavailable.map((c) => `? ${c.criterion} — ${c.reason}`)
  ];

  return { matchStatus, score, explanation, matchBreakdown: { matched, unmet, unavailable }, matchDetails };
}

module.exports = { evaluateMatch };
