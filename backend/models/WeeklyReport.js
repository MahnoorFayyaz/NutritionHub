const mongoose = require('./_mongoose');

const WeeklyReportSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  weekStartDate: { type: String, required: true },
  weekEndDate: { type: String, required: true },
  avgDailySteps: { type: Number, default: 0 },
  stepGoalRate: { type: Number, default: 0 },
  calorieDaysLogged: { type: Number, default: 0 },
  totalExerciseMinutes: { type: Number, default: 0 },
  waterConsistencyRate: { type: Number, default: 0 },
  habitCompletionRate: { type: Number, default: 0 },
  aiSummary: { type: String, default: '' }
}, { timestamps: true });

WeeklyReportSchema.index({ userId: 1, weekStartDate: 1 }, { unique: true });

module.exports = mongoose.model('WeeklyReport', WeeklyReportSchema);
