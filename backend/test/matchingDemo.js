// Run: node test/matchingDemo.js   (from the backend folder; no database needed)
const { parseCriteria, describeCriteria } = require('../services/criteriaParser');
const { evaluateMatch } = require('../services/matchingEngine');

const text = `Inclusion Criteria:
- Adults aged 18 to 65 years with Type 2 Diabetes
- HbA1c between 7.0% and 10.5%
- BMI of 25 or higher
- eGFR at least 60 mL/min
- On stable metformin dose
Exclusion Criteria:
- History of heart failure or chronic kidney disease
- Currently taking insulin
- Pregnant or breastfeeding women
- Fasting glucose above 250 mg/dL`;

const { criteria, warnings } = parseCriteria(text);
console.log('PARSED:\n', JSON.stringify(criteria, null, 2));
console.log('PREVIEW:', describeCriteria(criteria));
console.log('WARNINGS:', warnings, '\n');

const labs = (o) => Object.entries(o).map(([testName, value]) => ({ testName, value, date: new Date('2026-11-01') }));
const patients = {
  'Anita (should be eligible)': { age: 45, gender: 'female', medicalConditions: ['Type 2 Diabetes Mellitus'], currentMedications: ['Metformin 500mg'], labResults: labs({ 'HbA1c': 8.2, 'BMI': 29, 'eGFR': 85, 'Fasting Glucose': 160 }) },
  'Ravi (HbA1c too low)': { age: 52, gender: 'male', medicalConditions: ['T2DM'], currentMedications: ['Metformin'], labResults: labs({ 'Glycated Hemoglobin': 6.2, 'BMI': 31, 'eGFR': 90, 'Fasting Glucose': 110 }) },
  'Sara (eGFR not submitted)': { age: 38, gender: 'female', medicalConditions: ['Type 2 Diabetes'], currentMedications: ['Metformin'], labResults: labs({ 'HbA1c': 9.1, 'BMI': 27, 'Fasting Glucose': 180 }) },
  'Kiran (on insulin, has CKD)': { age: 60, gender: 'male', medicalConditions: ['Type 2 Diabetes', 'CKD'], currentMedications: ['Insulin glargine', 'Metformin'], labResults: labs({ 'HbA1c': 9.5, 'BMI': 33, 'eGFR': 70, 'Fasting Glucose': 200 }) },
  'Meena (just "Diabetes")': { age: 50, gender: 'female', medicalConditions: ['Diabetes'], currentMedications: ['Metformin'], labResults: labs({ 'HbA1c': 8.0, 'BMI': 28, 'eGFR': 75, 'Fasting Glucose': 150 }) }
};

for (const [name, p] of Object.entries(patients)) {
  const r = evaluateMatch(criteria, p);
  console.log(`\n== ${name} -> ${r.matchStatus} (score ${r.score}) — ${r.explanation}`);
  r.matchDetails.forEach((d) => console.log('  ' + d));
}

// A second, differently-worded trial to test the parser
const t2 = parseCriteria(`Women aged 40-70 with breast cancer. Hemoglobin of 10 g/dL or higher. No history of stroke, without current anticoagulant use. Patients younger than 18 or older than 75 are excluded.`);
console.log('\nTRIAL 2:', JSON.stringify(t2.criteria), t2.warnings);