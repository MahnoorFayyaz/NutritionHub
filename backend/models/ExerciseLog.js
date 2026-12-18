const mongoose = require('./_mongoose');

const ExerciseLogSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  date: {
    type: String, // YYYY-MM-DD
    required: true
  },
  activityName: {
    type: String,
    required: true
  },
  durationMinutes: {
    type: Number,
    required: true
  },
  caloriesBurned: {
    type: Number,
    default: 0
  },
  intensity: {
    type: String,
    enum: ['Light', 'Moderate', 'High'],
    default: 'Moderate'
  },
  notes: {
    type: String,
    default: ''
  }
}, { timestamps: true });

module.exports = mongoose.model('ExerciseLog', ExerciseLogSchema);
