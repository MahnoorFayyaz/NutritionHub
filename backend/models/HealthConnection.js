const mongoose = require('./_mongoose');

const ProviderConnectionSchema = new mongoose.Schema({
  connected: { type: Boolean, default: false },
  permissionStatus: {
    type: String,
    enum: ['not_requested', 'granted', 'denied', 'revoked', 'unavailable'],
    default: 'not_requested'
  },
  accessToken: { type: String, default: null },
  refreshToken: { type: String, default: null },
  tokenExpiresAt: { type: Date, default: null },
  scopes: { type: [String], default: [] },
  externalAccountId: { type: String, default: null },
  deviceModel: { type: String, default: null },
  lastSyncedAt: { type: Date, default: null },
  syncStatus: { type: String, default: 'idle' },
  lastError: { type: String, default: ''}
}, { _id: false });

const HealthConnectionSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true
  },
  provider: { type: String, default: 'google_health' },
  accessToken: { type: String, default: null },
  refreshToken: { type: String, default: null },
  tokenExpiresAt: { type: Date, default: null },
  scopes: { type: [String], default: [] },
  permissionStatus: {
    type: String,
    enum: ['not_requested', 'granted', 'denied', 'revoked', 'unavailable'],
    default: 'not_requested'
  },
  isConnected: { type: Boolean, default: false },
  lastSyncedAt: { type: Date, default: null },
  syncStatus: { type: String, default: 'idle' },
  lastError: { type: String, default: '' },
  providers: {
    google_health: { type: ProviderConnectionSchema, default: () => ({}) },
    fitbit: { type: ProviderConnectionSchema, default: () => ({}) },
    health_connect: { type: ProviderConnectionSchema, default: () => ({}) },
    native_step_counter: { type: ProviderConnectionSchema, default: () => ({}) }
  }
}, { timestamps: true });

module.exports = mongoose.model('HealthConnection', HealthConnectionSchema);
