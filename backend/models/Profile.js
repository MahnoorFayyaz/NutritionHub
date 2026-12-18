const mongoose = require('./_mongoose');

const ProfileSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true
  },
  fullName: {
    type: String,
    required: true,
    trim: true
  },
  age: { type: Number, default: 25 },
  gender: { type: String, default: 'Prefer not to say' },
  heightCm: { type: Number, default: 170 },
  weightKg: { type: Number, default: 65 },
  activityLevel: { type: String, default: 'Moderate' },
  lifestylePreferences: { type: String, default: '' },
  timezone: { type: String, default: 'UTC' },
  chatwootContactId: { type: Number, default: null },
  onboardingCompleted: { type: Boolean, default: false }
}, { timestamps: true });

module.exports = mongoose.model('Profile', ProfileSchema);
