// Converts plain-English eligibility text into the Trial.eligibilityCriteria structure.
// Rule-based (no paid API): sentence segmentation -> inclusion/exclusion polarity
// -> lab / age / gender / condition / medication extraction.
//
// parseCriteria(text) => { criteria, warnings }
// Notes: age bounds are treated as inclusive ("over 18" => minAge 18).

const { LABS, normalize, conditionIndex, medicationIndex } = require('./medicalOntology');

// ---------- operators ----------
const OP_MAP = {
  '>=': '>=', '≥': '>=', 'greater than or equal to': '>=', 'no less than': '>=', 'not less than': '>=',
  'not below': '>=', 'not under': '>=', 'at least': '>=', 'minimum of': '>=',
  '<=': '<=', '≤': '<=', 'less than or equal to': '<=', 'no more than': '<=', 'not more than': '<=',
  'not exceeding': '<=', 'not above': '<=', 'not over': '<=', 'not greater than': '<=', 'at most': '<=',
  'maximum of': '<=', 'up to': '<=',
  '>': '>', 'greater than': '>', 'more than': '>', 'higher than': '>', 'exceeding': '>', 'exceeds': '>',
  'above': '>', 'over': '>',
  '<': '<', 'less than': '<', 'lower than': '<', 'below': '<', 'under': '<',
  '=': '=', 'equal to': '='
};
const OPS = Object.keys(OP_MAP).sort((a, b) => b.length - a.length).join('|');
const NUM = '(\\d+(?:\\.\\d+)?)';
const NOTNUM = '[^0-9<>=≤≥]';

const RANGE = new RegExp(`^${NOTNUM}{0,25}?(?:between|from|ranging from|range of)\\s*${NUM}\\s*[%a-zA-Z/]{0,8}\\s*(?:and|to|-|–)\\s*${NUM}`, 'i');
const BARE_RANGE = new RegExp(`^\\s*(?:of\\s+|is\\s+|:\\s*)?${NUM}\\s*[%a-zA-Z/]{0,8}?\\s*(?:-|–|to)\\s*${NUM}`, 'i');
const SUFFIX = new RegExp(`^${NOTNUM}{0,15}?${NUM}\\s*[%a-zA-Z/]{0,8}\\s*(?:or|and)\\s*(higher|above|greater|more|over|lower|below|less|under)\\b`, 'i');
const SINGLE = new RegExp(`^${NOTNUM}{0,25}?(${OPS})\\s*(?:of\\s+)?${NUM}`, 'i');
const SECOND = new RegExp(`^\\s*[%a-zA-Z/]{0,8}?\\s*(?:and|but|,)?\\s*(${OPS})\\s*(?:of\\s+)?${NUM}`, 'i');
const UP = new Set(['higher', 'above', 'greater', 'more', 'over']);

function parseComparators(tail) {
  let m = RANGE.exec(tail);
  if (m) {
    return { bounds: [{ op: '>=', value: +m[1] }, { op: '<=', value: +m[2] }], consumed: m[0].length };
  }
  m = BARE_RANGE.exec(tail);
  if (m) {
    return { bounds: [{ op: '>=', value: +m[1] }, { op: '<=', value: +m[2] }], consumed: m[0].length };
  }
  m = SUFFIX.exec(tail);
  if (m) {
    return { bounds: [{ op: UP.has(m[2].toLowerCase()) ? '>=' : '<=', value: +m[1] }], consumed: m[0].length };
  }
  m = SINGLE.exec(tail);
  if (m) {
    const bounds = [{ op: OP_MAP[m[1].toLowerCase()], value: +m[2] }];
    let consumed = m[0].length;
    const m2 = SECOND.exec(tail.slice(consumed));
    if (m2) {
      bounds.push({ op: OP_MAP[m2[1].toLowerCase()], value: +m2[2] });
      consumed += m2[0].length;
    }
    return { bounds, consumed };
  }
  return null;
}

// ---------- labs ----------
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const LAB_REGEXES = LABS.flatMap((lab) =>
  lab.aliases.map((alias) => ({
    name: lab.name,
    len: alias.length,
    re: new RegExp(`\\b${normalize(alias).split(' ').map(escapeRe).join('[\\s\\-]*')}\\b`, 'gi')
  }))
).sort((a, b) => b.len - a.len);

function extractLabs(text) {
  const taken = [];
  const labs = [];
  for (const { name, re } of LAB_REGEXES) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
      const s = m.index;
      const e = s + m[0].length;
      if (taken.some(([a, b]) => s < b && e > a)) continue;
      const parsed = parseComparators(text.slice(e, e + 80));
      if (!parsed) continue;
      taken.push([s, e + parsed.consumed]);
      labs.push({ name, bounds: parsed.bounds });
    }
  }
  let masked = text;
  for (const [a, b] of taken) masked = masked.slice(0, a) + ' '.repeat(b - a) + masked.slice(b);
  return { labs, masked };
}

// ---------- age ----------
const AGE_CTX = /\b(ages?|aged|older|younger|adults?|years?\s+(?:of age|old)|y\/o)\b|\d{1,3}\s*(?:-|–|to|and)\s*\d{1,3}\s*(?:years|yrs)\b/i;

function parseAge(text) {
  if (!AGE_CTX.test(text)) return null;
  let min = null;
  let max = null;
  let m = text.match(/\b(\d{1,3})\s*(?:-|–|to|and)\s*(\d{1,3})\b/);
  if (m && +m[1] < +m[2] && +m[2] <= 120) {
    return { min: +m[1], max: +m[2] };
  }
  // prefix forms first ("older than 75", "younger than 18")
  m = text.match(/\b(?:at least|older than|over|above|minimum age(?: of)?|aged?\s*(?:>=|≥|>))\s*(\d{1,3})\b/i);
  if (m) min = +m[1];
  m = text.match(/\b(?:younger than|under|below|less than|at most|no older than|not older than|up to|maximum age(?: of)?|aged?\s*(?:<=|≤|<))\s*(\d{1,3})\b/i);
  if (m) max = +m[1];
  // suffix forms ("18 years or older") only if prefix forms found nothing
  if (min === null) {
    m = text.match(/\b(\d{1,3})\s*(?:years?|yrs?)?\s*(?:of age\s*)?(?:or|and)\s*(?:older|above|over)\b/i) || text.match(/\b(\d{1,3})\s*\+/);
    if (m) min = +m[1];
  }
  if (max === null) {
    m = text.match(/\b(\d{1,3})\s*(?:years?|yrs?)?\s*(?:of age\s*)?(?:or|and)\s*(?:younger|below|under)\b/i);
    if (m) max = +m[1];
  }
  if (min === null && max === null) return null;
  return { min, max };
}

// ---------- segmentation & polarity ----------
function splitSegments(text) {
  const segs = [];
  let mode = null;
  for (let line of String(text).split(/\r?\n/)) {
    line = line.replace(/^\s*(?:[-*•●▪]|\d+[.)])\s*/, '').trim();
    if (!line) continue;
    const h = line.match(/^(?:key\s+)?(inclusion|exclusion)(?:\s+criteria)?\s*:?\s*(.*)$/i);
    if (h) {
      mode = h[1].toLowerCase();
      line = h[2].trim();
      if (!line) continue;
    }
    for (const s of line.split(/(?<=[.;])\s+(?=[A-Z0-9(])/)) {
      if (s.trim()) segs.push({ text: s.trim(), explicit: mode });
    }
  }
  return segs;
}

const WHOLE_EXCL = /\b(exclu\w*|ineligible|not eligible|disqualif\w*)\b/i;
const PREFIX_EXCL = /\b(?:must not|should not|do(?:es)? not|cannot|no (?:history|prior|current|known|evidence|previous|recent|use)|not (?:be |currently |concurrently )*(?:taking|receiving|on|using|pregnant|diagnosed|breastfeeding)|without|free (?:of|from)|absence of|never)\b/i;

function splitPolarity({ text, explicit }) {
  if (explicit === 'exclusion' || WHOLE_EXCL.test(text)) return [{ text, polarity: 'exclusion' }];
  const m = PREFIX_EXCL.exec(text);
  if (m) {
    const before = text.slice(0, m.index).trim();
    const parts = [];
    if (before) parts.push({ text: before, polarity: 'inclusion' });
    parts.push({ text: text.slice(m.index), polarity: 'exclusion' });
    return parts;
  }
  return [{ text, polarity: 'inclusion' }];
}

// ---------- main ----------
const INVERT = { '<': '>=', '<=': '>', '>': '<=', '>=': '<' };
const push = (arr, v) => { if (!arr.includes(v)) arr.push(v); };

function parseCriteria(rawText = '') {
  const criteria = {
    gender: 'any',
    requiredConditions: [],
    excludedConditions: [],
    requiredMedications: [],
    excludedMedications: [],
    labRequirements: []
  };
  const warnings = [];
  const mins = [];
  const maxs = [];
  const genders = new Set();

  for (const seg of splitSegments(rawText)) {
    for (const { text, polarity } of splitPolarity(seg)) {
      const excl = polarity === 'exclusion';
      const { labs, masked } = extractLabs(text);

      for (const lab of labs) {
        if (excl && lab.bounds.length > 1) {
          warnings.push(`Could not represent excluded range for ${lab.name}: "${text.trim()}"`);
          continue;
        }
        for (const b of lab.bounds) {
          let op = b.op;
          if (excl) {
            op = INVERT[op];
            if (!op) { warnings.push(`Skipped unsupported exclusion on ${lab.name}`); continue; }
          }
          if (!criteria.labRequirements.some((l) => l.testName === lab.name && l.operator === op && l.value === b.value)) {
            criteria.labRequirements.push({ testName: lab.name, operator: op, value: b.value });
          }
        }
      }

      const age = parseAge(masked);
      if (age) {
        let { min, max } = age;
        if (excl) [min, max] = [max, min];
        if (min !== null) mins.push(min);
        if (max !== null) maxs.push(max);
      } else if (!excl && /\badults?\b/i.test(masked)) {
        mins.push(18);
      }

      if (!excl) {
        if (/\b(females?|women|woman)\b/i.test(masked)) genders.add('female');
        if (/\b(males?|men|man)\b/i.test(masked)) genders.add('male');
      }

      for (const c of conditionIndex.findTerms(masked)) {
        push(excl ? criteria.excludedConditions : criteria.requiredConditions, c);
      }
      for (const d of medicationIndex.findTerms(masked)) {
        push(excl ? criteria.excludedMedications : criteria.requiredMedications, d);
      }
    }
  }

  if (mins.length) criteria.minAge = Math.max(...mins);
  if (maxs.length) criteria.maxAge = Math.min(...maxs);
  if (genders.size === 1) criteria.gender = [...genders][0];

  const empty = !mins.length && !maxs.length && criteria.gender === 'any' &&
    !criteria.requiredConditions.length && !criteria.excludedConditions.length &&
    !criteria.requiredMedications.length && !criteria.excludedMedications.length &&
    !criteria.labRequirements.length;
  if (empty && String(rawText).trim()) warnings.push('No structured criteria could be extracted from the text.');

  return { criteria, warnings };
}

// Human-readable preview (for the organization to confirm before publishing)
function describeCriteria(c) {
  const out = [];
  if (c.minAge != null || c.maxAge != null) out.push(`Age ${c.minAge ?? '—'} to ${c.maxAge ?? '—'}`);
  if (c.gender && c.gender !== 'any') out.push(`Gender: ${c.gender}`);
  c.requiredConditions?.forEach((x) => out.push(`Must have: ${x}`));
  c.excludedConditions?.forEach((x) => out.push(`Must not have: ${x}`));
  c.requiredMedications?.forEach((x) => out.push(`Must be on: ${x}`));
  c.excludedMedications?.forEach((x) => out.push(`Must not take: ${x}`));
  c.labRequirements?.forEach((l) => out.push(`${l.testName} ${l.operator} ${l.value}`));
  return out;
}

module.exports = { parseCriteria, describeCriteria };