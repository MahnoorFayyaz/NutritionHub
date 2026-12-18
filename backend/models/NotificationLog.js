const mongoose = require('./_mongoose');

const NotificationLogSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  eventType: {
    type: String,
    required: true,
    enum: [
      'user.registered',
      'food.no_food_logged_today',
      'calorie.limit_exceeded',
      'fitness.milestone_achieved',
      'activity.reminder',
      'hydration.reminder',
      'inactivity.reminder',
      'weekly.report'
    ]
  },
  dedupeKey: {
    type: String,
    required: true
  },
  milestoneId: {
    type: String,
    default: null
  },
  dateKey: {
    type: String, // YYYY-MM-DD in user's local timezone
    required: true
  },
  channel: {
    type: String,
    default: 'n8n_whatsapp'
  },
  status: {
    type: String,
    enum: ['pending', 'queued_to_n8n', 'delivered', 'failed', 'skipped'],
    default: 'pending'
  },
  recipientMasked: {
    type: String,
    default: ''
  },
  n8nStatusCode: {
    type: Number,
    default: null
  },
  errorMessage: {
    type: String,
    default: ''
  },
  metadata: {
    type: Object,
    default: {}
  }
}, { timestamps: true });

NotificationLogSchema.index({ userId: 1, dedupeKey: 1 }, { unique: true });
NotificationLogSchema.index({ eventType: 1, dateKey: 1 });

module.exports = mongoose.model('NotificationLog', NotificationLogSchema);
