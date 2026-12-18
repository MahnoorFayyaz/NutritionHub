const mongoose = require('./_mongoose');

const GoalSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true
  },
  dailySteps: { type: Number, default: 9000 },
  dailyWaterMl: { type: Number, default: 2000 },
  dailyCalories: { type: Number, default: 1900 },
  sleepHours: { type: Number, default: 8.0 }
}, { timestamps: true });

module.exports = mongoose.model('Goal', GoalSchema);
