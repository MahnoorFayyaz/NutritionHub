const mongoose = require('./_mongoose');

const HabitSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  habitKey: { type: String, default: null },
  name: { type: String, required: true },
  category: { type: String, default: 'General' },
  description: { type: String, default: '' },
  icon: { type: String, default: 'bi-check-circle' },
  isPredefined: { type: Boolean, default: false },
  enabled: { type: Boolean, default: true },
  targetValue: { type: Number, default: null },
  targetUnit: { type: String, default: '' },
  streak: { type: Number, default: 0 },
  longestStreak: { type: Number, default: 0 }
}, { timestamps: true });

HabitSchema.index({ userId: 1, habitKey: 1 });

module.exports = mongoose.model('Habit', HabitSchema);
