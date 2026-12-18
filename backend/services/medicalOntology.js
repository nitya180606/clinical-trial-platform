// Small medical ontology used for the "semantic" half of matching.
// Maps synonyms / brand names / abbreviations to one canonical name, and
// supports parent-child hierarchy (e.g. Type 2 Diabetes -> Diabetes).
// Extend the arrays below to cover more diseases, drugs and tests.

const normalize = (s = '') => String(s).toLowerCase().replace(/[^a-z0-9+]+/g, ' ').trim();

const STOP = new Set(['of', 'the', 'and', 'with', 'disease', 'syndrome', 'disorder', 'chronic', 'history']);
const tokens = (s) => normalize(s).split(' ').filter((t) => t && !STOP.has(t));

// Jaccard similarity on content words: fallback for terms not in the ontology
function tokenSimilarity(a, b) {
  const A = new Set(tokens(a));
  const B = new Set(tokens(b));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
}

function buildIndex(entries, synKey = 'synonyms') {
  const byName = new Map(entries.map((e) => [e.name, e]));
  const byTerm = new Map();
  const terms = [];
  for (const e of entries) {
    for (const s of [e.name, ...(e[synKey] || [])]) {
      const n = normalize(s);
      if (n && !byTerm.has(n)) {
        byTerm.set(n, e.name);
        terms.push({ term: n, canonical: e.name });
      }
    }
  }
  terms.sort((a, b) => b.term.length - a.term.length); // longest first

  const ancestors = (name) => {
    const out = [];
    let cur = byName.get(name);
    while (cur && cur.parent) {
      out.push(cur.parent);
      cur = byName.get(cur.parent);
    }
    return out;
  };

  // Find every known term inside free text (longest match wins, no overlaps)
  const findTerms = (text) => {
    let t = ' ' + normalize(text) + ' ';
    const found = [];
    for (const { term, canonical } of terms) {
      const needle = ' ' + term + ' ';
      let i;
      while ((i = t.indexOf(needle)) !== -1) {
        if (!found.includes(canonical)) found.push(canonical);
        t = t.slice(0, i) + ' ' + ' '.repeat(term.length) + ' ' + t.slice(i + needle.length);
      }
    }
    return found;
  };

  const resolve = (text) => {
    const n = normalize(text);
    if (byTerm.has(n)) return byTerm.get(n);
    return findTerms(text)[0] || null;
  };

  return { byName, byTerm, ancestors, findTerms, resolve };
}

const CONDITIONS = [
  { name: 'Diabetes', synonyms: ['diabetes', 'diabetes mellitus'] },
  { name: 'Type 2 Diabetes', parent: 'Diabetes', synonyms: ['type 2 diabetes', 'type ii diabetes', 'type 2 diabetes mellitus', 't2dm', 't2d', 'niddm', 'adult onset diabetes'] },
  { name: 'Type 1 Diabetes', parent: 'Diabetes', synonyms: ['type 1 diabetes', 'type i diabetes', 't1dm', 'iddm', 'juvenile diabetes'] },
  { name: 'Hypertension', synonyms: ['hypertension', 'high blood pressure', 'htn', 'elevated blood pressure'] },
  { name: 'Asthma', synonyms: ['asthma', 'bronchial asthma'] },
  { name: 'COPD', synonyms: ['copd', 'chronic obstructive pulmonary disease', 'emphysema', 'chronic bronchitis'] },
  { name: 'Chronic Kidney Disease', synonyms: ['chronic kidney disease', 'ckd', 'chronic renal failure', 'renal insufficiency', 'kidney disease'] },
  { name: 'Heart Failure', synonyms: ['heart failure', 'congestive heart failure', 'chf', 'cardiac failure'] },
  { name: 'Coronary Artery Disease', synonyms: ['coronary artery disease', 'cad', 'ischemic heart disease', 'coronary heart disease'] },
  { name: 'Myocardial Infarction', synonyms: ['myocardial infarction', 'heart attack'] },
  { name: 'Stroke', synonyms: ['stroke', 'cerebrovascular accident', 'cva'] },
  { name: 'Obesity', synonyms: ['obesity', 'obese'] },
  { name: 'Hyperlipidemia', synonyms: ['hyperlipidemia', 'high cholesterol', 'dyslipidemia', 'hypercholesterolemia'] },
  { name: 'Cancer', synonyms: ['cancer', 'malignancy', 'carcinoma', 'tumor', 'tumour'] },
  { name: 'Breast Cancer', parent: 'Cancer', synonyms: ['breast cancer', 'breast carcinoma', 'mammary carcinoma'] },
  { name: 'Lung Cancer', parent: 'Cancer', synonyms: ['lung cancer', 'lung carcinoma', 'nsclc'] },
  { name: 'Depression', synonyms: ['depression', 'major depressive disorder', 'mdd', 'clinical depression'] },
  { name: 'Rheumatoid Arthritis', synonyms: ['rheumatoid arthritis'] },
  { name: 'Osteoarthritis', synonyms: ['osteoarthritis'] },
  { name: 'Epilepsy', synonyms: ['epilepsy', 'seizure disorder'] },
  { name: 'Migraine', synonyms: ['migraine', 'chronic migraine'] },
  { name: "Alzheimer's Disease", synonyms: ["alzheimer's disease", 'alzheimers', 'dementia'] },
  { name: 'Hypothyroidism', synonyms: ['hypothyroidism', 'underactive thyroid'] },
  { name: 'Anemia', synonyms: ['anemia', 'anaemia'] },
  { name: 'Liver Disease', synonyms: ['liver disease', 'hepatic impairment', 'cirrhosis', 'liver failure'] },
  { name: 'Hepatitis B', synonyms: ['hepatitis b', 'hbv'] },
  { name: 'Hepatitis C', synonyms: ['hepatitis c', 'hcv'] },
  { name: 'HIV', synonyms: ['hiv', 'human immunodeficiency virus', 'aids'] },
  { name: 'Pregnancy', synonyms: ['pregnancy', 'pregnant', 'breastfeeding', 'lactating', 'nursing mothers'] }
];

const MEDICATIONS = [
  { name: 'Insulin', synonyms: ['insulin', 'insulin glargine', 'insulin lispro', 'insulin aspart', 'lantus', 'humalog', 'novolog'] },
  { name: 'Metformin', synonyms: ['metformin', 'glucophage'] },
  { name: 'Sulfonylureas', synonyms: ['sulfonylurea', 'sulfonylureas', 'glimepiride', 'glipizide', 'glyburide'] },
  { name: 'Anticoagulants', synonyms: ['anticoagulant', 'anticoagulants', 'blood thinner', 'blood thinners', 'heparin', 'rivaroxaban', 'apixaban'] },
  { name: 'Warfarin', parent: 'Anticoagulants', synonyms: ['warfarin', 'coumadin'] },
  { name: 'Aspirin', synonyms: ['aspirin', 'acetylsalicylic acid'] },
  { name: 'Statins', synonyms: ['statin', 'statins', 'atorvastatin', 'simvastatin', 'rosuvastatin', 'lipitor'] },
  { name: 'Corticosteroids', synonyms: ['corticosteroid', 'corticosteroids', 'steroids', 'prednisone', 'prednisolone', 'dexamethasone', 'hydrocortisone'] },
  { name: 'Immunosuppressants', synonyms: ['immunosuppressant', 'immunosuppressants', 'methotrexate', 'cyclosporine', 'tacrolimus'] },
  { name: 'ACE Inhibitors', synonyms: ['ace inhibitor', 'ace inhibitors', 'lisinopril', 'enalapril', 'ramipril'] },
  { name: 'Beta Blockers', synonyms: ['beta blocker', 'beta blockers', 'metoprolol', 'atenolol', 'propranolol'] },
  { name: 'NSAIDs', synonyms: ['nsaid', 'nsaids', 'ibuprofen', 'naproxen', 'diclofenac'] },
  { name: 'Antidepressants', synonyms: ['antidepressant', 'antidepressants', 'sertraline', 'fluoxetine', 'escitalopram'] },
  { name: 'Chemotherapy', synonyms: ['chemotherapy', 'cisplatin', 'paclitaxel', 'doxorubicin'] }
];

const LABS = [
  { name: 'HbA1c', unit: '%', aliases: ['hba1c', 'hemoglobin a1c', 'haemoglobin a1c', 'glycated hemoglobin', 'glycosylated hemoglobin', 'a1c'] },
  { name: 'Fasting Glucose', unit: 'mg/dL', aliases: ['fasting blood glucose', 'fasting plasma glucose', 'fasting glucose', 'fasting blood sugar', 'fbs'] },
  { name: 'Blood Glucose', unit: 'mg/dL', aliases: ['blood glucose', 'blood sugar', 'random glucose'] },
  { name: 'Creatinine', unit: 'mg/dL', aliases: ['serum creatinine', 'creatinine'] },
  { name: 'eGFR', unit: 'mL/min', aliases: ['egfr', 'estimated glomerular filtration rate', 'glomerular filtration rate', 'gfr'] },
  { name: 'Hemoglobin', unit: 'g/dL', aliases: ['hemoglobin', 'haemoglobin', 'hb'] },
  { name: 'BMI', unit: 'kg/m2', aliases: ['bmi', 'body mass index'] },
  { name: 'Systolic BP', unit: 'mmHg', aliases: ['systolic blood pressure', 'systolic bp', 'sbp'] },
  { name: 'Diastolic BP', unit: 'mmHg', aliases: ['diastolic blood pressure', 'diastolic bp', 'dbp'] },
  { name: 'LDL Cholesterol', unit: 'mg/dL', aliases: ['ldl cholesterol', 'ldl c', 'ldl'] },
  { name: 'HDL Cholesterol', unit: 'mg/dL', aliases: ['hdl cholesterol', 'hdl c', 'hdl'] },
  { name: 'Total Cholesterol', unit: 'mg/dL', aliases: ['total cholesterol', 'cholesterol'] },
  { name: 'Triglycerides', unit: 'mg/dL', aliases: ['triglycerides', 'triglyceride'] },
  { name: 'Platelet Count', unit: '10^3/uL', aliases: ['platelet count', 'platelets'] },
  { name: 'WBC', unit: '10^3/uL', aliases: ['white blood cell count', 'leukocyte count', 'wbc'] },
  { name: 'ALT', unit: 'U/L', aliases: ['alanine aminotransferase', 'sgpt', 'alt'] },
  { name: 'AST', unit: 'U/L', aliases: ['aspartate aminotransferase', 'sgot', 'ast'] },
  { name: 'Bilirubin', unit: 'mg/dL', aliases: ['total bilirubin', 'bilirubin'] },
  { name: 'LVEF', unit: '%', aliases: ['left ventricular ejection fraction', 'ejection fraction', 'lvef'] },
  { name: 'TSH', unit: 'mIU/L', aliases: ['thyroid stimulating hormone', 'tsh'] }
];

const conditionIndex = buildIndex(CONDITIONS);
const medicationIndex = buildIndex(MEDICATIONS);
const labIndex = buildIndex(LABS, 'aliases');
const LAB_UNITS = Object.fromEntries(LABS.map((l) => [l.name, l.unit]));

const canonicalLab = (name) => labIndex.resolve(name) || name;

module.exports = {
  normalize, tokenSimilarity,
  CONDITIONS, MEDICATIONS, LABS,
  conditionIndex, medicationIndex, labIndex, LAB_UNITS, canonicalLab
};