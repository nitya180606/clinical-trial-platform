const mongoose = require('mongoose');

// One criterion's result (shown to both participant and organization)
const criterionResult = new mongoose.Schema({
  type: String,        // age | gender | condition | exclusion_condition | medication | exclusion_medication | lab
  criterion: String,   // e.g. "HbA1c >= 7 %"
  reason: String,      // e.g. "HbA1c is 6.2, which does not satisfy >= 7"
  patientValue: String,
  via: String          // exact | synonym | hierarchy | fuzzy (semantic match type)
}, { _id: false });

const applicationSchema = new mongoose.Schema({
  trial: { type: mongoose.Schema.Types.ObjectId, ref: 'Trial', required: true },
  participant: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  matchStatus: { type: String, enum: ['eligible', 'not_eligible', 'needs_review'], required: true },
  score: { type: Number, min: 0, max: 100 },               // NEW: compatibility score
  explanation: String,                                      // NEW: one-line summary
  matchBreakdown: {                                         // NEW: structured result analysis
    matched: [criterionResult],
    unmet: [criterionResult],
    unavailable: [criterionResult]
  },
  matchDetails: [String],                                   // kept: plain-text lines
  orgDecision: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
  appliedAt: { type: Date, default: Date.now },
  participantResponse: { type: String, enum: ['pending', 'accepted', 'declined'], default: 'pending' }
});

// A participant can apply to a trial only once
applicationSchema.index({ trial: 1, participant: 1 }, { unique: true });

module.exports = mongoose.model('Application', applicationSchema);


// const mongoose = require('mongoose');

// const applicationSchema = new mongoose.Schema({
//   trial: { type: mongoose.Schema.Types.ObjectId, ref: 'Trial', required: true },
//   participant: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
//   matchStatus: { type: String, enum: ['eligible', 'not_eligible', 'needs_review'], required: true },
//   matchDetails: [String],
//   orgDecision: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
//   appliedAt: { type: Date, default: Date.now },
//   participantResponse: {
//   type: String,
//   enum: ['pending', 'accepted', 'declined'],
//   default: 'pending'
// }
// });

// module.exports = mongoose.model('Application', applicationSchema);