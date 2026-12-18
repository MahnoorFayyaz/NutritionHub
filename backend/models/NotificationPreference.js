const mongoose = require('./_mongoose');

const NotificationPreferenceSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true
  },
  whatsappNumber: { type: String, default: '' },
  whatsappOptIn: { type: Boolean, default: false },
  timezone: { type: String, default: 'UTC' },
  calorieReminder: { type: Boolean, default: true },
  calorieReminderTime: { type: String, default: '20:00' },
  calorieLimitAlert: { type: Boolean, default: true },
  activityReminder: { type: Boolean, default: true },
  hydrationReminder: { type: Boolean, default: true },
  hydrationIntervalHours: { type: Number, default: 2 },
  inactivityReminder: { type: Boolean, default: true },
  weeklyReportReminder: { type: Boolean, default: true },
  achievementAlerts: { type: Boolean, default: true }
}, { timestamps: true });

module.exports = mongoose.model('NotificationPreference', NotificationPreferenceSchema);
