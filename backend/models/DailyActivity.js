const mongoose = require('./_mongoose');

const SourceRecordSchema = new mongoose.Schema({
  source: { type: String, required: true }, // 'health_connect' | 'google_health' | 'fitbit' | 'manual'
  steps: { type: Number, default: 0 },
  distanceKm: { type: Number, default: 0 },
  activeMinutes: { type: Number, default: 0 },
  caloriesBurned: { type: Number, default: 0 },
  syncedAt: { type: Date, default: Date.now },
  syncHash: { type: String, default: '' }
}, { _id: false });

const DailyActivitySchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  date: {
    type: String, // YYYY-MM-DD
    required: true
  },
  steps: { type: Number, default: 0 },
  distanceKm: { type: Number, default: 0 },
  activeMinutes: { type: Number, default: 0 },
  caloriesBurned: { type: Number, default: 0 },
  source: { type: String, default: 'Manual Log' },
  lastSyncedAt: { type: Date, default: null },
  sourceRecords: { type: [SourceRecordSchema], default: [] }
}, { timestamps: true });

DailyActivitySchema.index({ userId: 1, date: 1 }, { unique: true });

module.exports = mongoose.model('DailyActivity', DailyActivitySchema);
