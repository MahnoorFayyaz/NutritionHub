/**
 * Health Data Connectivity & Deduplicated Step Synchronization Service
 * Supports:
 * 1. Android Health Connect (via official Jetpack Health Connect companion app bridge)
 * 2. Google Health API (OAuth 2.0 cloud API - NOT deprecated Google Fit REST APIs)
 * 3. Fitbit Web API â€” sunset 2026-11-02. New connect/sync calls are refused.
 *    Previously stored Fitbit totals still participate in deduplication.
 * 4. Manual Step Entry Fallback
 *
 * Never fabricates step counts or hides missing credentials behind fake sync results.
 */

const crypto = require('crypto');
const HealthConnection = require('../models/HealthConnection');
const DailyActivity = require('../models/DailyActivity');
const Profile = require('../models/Profile');
const { JWT_SECRET, safeCompareSecret } = require('../middleware/auth');
const n8nWebhookService = require('./n8nWebhookService');
const {
  selectDailyRollupSteps,
  mergeSourceSteps,
  chooseAuthoritativeActivity
} = require('./stepAggregation');

const GOOGLE_HEALTH_SCOPE = 'https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly';
const FITBIT_SUNSET_DATE = '2026-11-02';
const FITBIT_SUNSET_MESSAGE = 'The Fitbit Web API was sunset on November 2, 2026. New Fitbit connections and sync are unavailable. Step history already stored is kept, and Fitbit devices can still reach NutritionHub through Android Health Connect or Google Health.';

const isRealConfigValue = (val) => {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  return !trimmed.startsWith('your_') && !trimmed.includes('your_google_');
};

const getGoogleConfig = () => ({
  clientId: process.env.GOOGLE_CLIENT_ID || '',
  clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
  redirectUri: process.env.GOOGLE_REDIRECT_URI || 'http://localhost:5000/auth/google/callback',
  apiBaseUrl: (process.env.GOOGLE_HEALTH_API_BASE_URL || 'https://health.googleapis.com/v4').replace(/\/+$/, ''),
  configured: isRealConfigValue(process.env.GOOGLE_CLIENT_ID) && isRealConfigValue(process.env.GOOGLE_CLIENT_SECRET)
});

const getFitbitConfig = () => ({
  clientId: process.env.FITBIT_CLIENT_ID || '',
  clientSecret: process.env.FITBIT_CLIENT_SECRET || '',
  redirectUri: process.env.FITBIT_REDIRECT_URI || 'http://localhost:5000/api/activity/fitbit/callback',
  configured: isRealConfigValue(process.env.FITBIT_CLIENT_ID) && isRealConfigValue(process.env.FITBIT_CLIENT_SECRET)
});

/**
 * Generates an HMAC-signed OAuth state token bound to userId & provider (10-minute TTL).
 */
const createOAuthState = (userId, provider) => {
  const payload = Buffer.from(JSON.stringify({
    uid: String(userId),
    provider,
    exp: Date.now() + 10 * 60 * 1000,
    nonce: crypto.randomBytes(8).toString('hex')
  })).toString('base64url');
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
};

const verifyOAuthState = (state, expectedProvider) => {
  if (typeof state !== 'string' || !state.includes('.')) return null;
  const [payload, sig] = state.split('.');
  const expectedSig = crypto.createHmac('sha256', JWT_SECRET).update(payload).digest('base64url');
  if (!safeCompareSecret(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!parsed.uid || parsed.provider !== expectedProvider) return null;
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch (e) {
    return null;
  }
};

const getGoogleAuthUrl = (userId) => {
  const cfg = getGoogleConfig();
  if (!cfg.configured) return null;
  const state = createOAuthState(userId, 'google_health');
  return (
    `https://accounts.google.com/o/oauth2/v2/auth` +
    `?client_id=${encodeURIComponent(cfg.clientId)}` +
    `&redirect_uri=${encodeURIComponent(cfg.redirectUri)}` +
    `&response_type=code` +
    `&scope=${encodeURIComponent(GOOGLE_HEALTH_SCOPE)}` +
    `&access_type=offline` +
    `&prompt=consent` +
    `&state=${encodeURIComponent(state)}`
  );
};

const getFitbitAuthUrl = () => null;

const ensureConnectionDoc = async (userId) => {
  let doc = await HealthConnection.findOne({ userId });
  if (!doc) {
    doc = await HealthConnection.create({ userId });
  }
  return doc;
};

/**
 * Exchanges authorization code for Google Health API OAuth tokens and stores securely.
 */
const handleGoogleOAuthCallback = async ({ code, error, state }) => {
  const verified = verifyOAuthState(state, 'google_health');
  if (!verified) {
    return { ok: false, status: 'invalid_state', message: 'Invalid or expired OAuth state.' };
  }

  const userId = verified.uid;
  const conn = await ensureConnectionDoc(userId);

  if (error) {
    const denied = error === 'access_denied';
    conn.permissionStatus = denied ? 'denied' : 'not_requested';
    conn.syncStatus = denied ? 'permission_denied' : 'error';
    conn.lastError = String(error);
    conn.providers.google_health.connected = false;
    conn.providers.google_health.permissionStatus = denied ? 'denied' : 'not_requested';
    conn.providers.google_health.lastError = String(error);
    await conn.save();
    return { ok: false, userId, status: denied ? 'denied' : 'error', message: error };
  }

  const cfg = getGoogleConfig();
  if (!cfg.configured || !code) {
    return { ok: false, userId, status: 'not_configured', message: 'Google OAuth credentials or authorization code missing.' };
  }

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      redirect_uri: cfg.redirectUri,
      grant_type: 'authorization_code'
    }),
    signal: AbortSignal.timeout(10000)
  });

  const tokenData = await res.json().catch(() => ({}));
  if (!res.ok || !tokenData.access_token) {
    conn.syncStatus = 'error';
    conn.lastError = tokenData.error_description || tokenData.error || 'Token exchange failed';
    await conn.save();
    return { ok: false, userId, status: 'token_error', message: conn.lastError };
  }

  const expiresAt = tokenData.expires_in ? new Date(Date.now() + Number(tokenData.expires_in) * 1000) : null;
  const scopes = tokenData.scope ? String(tokenData.scope).split(/\s+/) : [GOOGLE_HEALTH_SCOPE];

  conn.provider = 'google_health';
  conn.accessToken = tokenData.access_token;
  if (tokenData.refresh_token) conn.refreshToken = tokenData.refresh_token;
  conn.tokenExpiresAt = expiresAt;
  conn.scopes = scopes;
  conn.permissionStatus = 'granted';
  conn.isConnected = true;
  conn.syncStatus = 'connected';
  conn.lastError = '';

  conn.providers.google_health = {
    connected: true,
    permissionStatus: 'granted',
    accessToken: tokenData.access_token,
    refreshToken: tokenData.refresh_token || conn.providers.google_health?.refreshToken || null,
    tokenExpiresAt: expiresAt,
    scopes,
    syncStatus: 'connected',
    lastError: ''
  };

  await conn.save();
  return { ok: true, userId, status: 'connected' };
};

/**
 * Fitbit Web API authorization is refused. The legacy API sunset on 2026-11-02.
 */
const handleFitbitOAuthCallback = async () => ({
  ok: false,
  status: 'api_sunset',
  code: 'API_SUNSET',
  message: FITBIT_SUNSET_MESSAGE
});

const refreshGoogleTokenIfNeeded = async (conn) => {
  const g = conn.providers?.google_health;
  if (!g?.connected || !g.accessToken) return null;
  if (!g.tokenExpiresAt || Date.now() < new Date(g.tokenExpiresAt).getTime() - 60000) {
    return g.accessToken;
  }
  const cfg = getGoogleConfig();
  if (!cfg.configured || !g.refreshToken) return g.accessToken;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      refresh_token: g.refreshToken,
      grant_type: 'refresh_token'
    }),
    signal: AbortSignal.timeout(8000)
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok && data.access_token) {
    g.accessToken = data.access_token;
    g.tokenExpiresAt = data.expires_in ? new Date(Date.now() + Number(data.expires_in) * 1000) : null;
    conn.accessToken = data.access_token;
    await conn.save();
    return data.access_token;
  }
  if (data.error === 'invalid_grant') {
    g.connected = false;
    g.permissionStatus = 'revoked';
    g.syncStatus = 'revoked';
    g.lastError = 'Google authorization was revoked.';
    await conn.save();
  }
  return null;
};

/**
 * Deduplicated multi-source DailyActivity synchronization engine.
 * - Replaces the per-source entry (never double-counting repeated syncs from the same source).
 * - Across overlapping step counters (health_connect, google_health, fitbit), uses the authoritative
 *   daily maximum rather than summing duplicate steps from two trackers worn simultaneously.
 */
const recordSynchronizedSteps = async ({
  userId,
  dateKey,
  sourceKey,
  steps,
  activeMinutes = 0,
  caloriesBurned = 0,
  distanceKm = null,
  manualMode = 'replace'
}) => {
  const cleanSteps = Math.max(0, Math.round(Number(steps) || 0));
  const cleanMins = Math.max(0, Math.round(Number(activeMinutes) || Math.round(cleanSteps / 110)));
  const cleanDist = distanceKm !== null && Number.isFinite(Number(distanceKm))
    ? Math.round(Number(distanceKm) * 10) / 10
    : Math.round((cleanSteps * 0.00075) * 10) / 10;
  const cleanCals = Math.max(0, Math.round(Number(caloriesBurned) || Math.round(cleanSteps * 0.04)));

  const syncHash = `${sourceKey}:${dateKey}:${cleanSteps}:${cleanMins}:${cleanCals}`;
  const now = new Date();

  let act = await DailyActivity.findOne({ userId, date: dateKey });
  if (!act) {
    act = new DailyActivity({ userId, date: dateKey, sourceRecords: [] });
  }

  const existingIdx = (act.sourceRecords || []).findIndex(r => r.source === sourceKey);
  if (existingIdx >= 0 && act.sourceRecords[existingIdx].syncHash === syncHash && manualMode !== 'add') {
    return {
      activity: act,
      deduplicated: true,
      steps: act.steps
    };
  }

  const priorSteps = existingIdx >= 0 ? (act.sourceRecords[existingIdx].steps || 0) : 0;
  if (sourceKey !== 'manual' && existingIdx >= 0 && cleanSteps < priorSteps) {
    return {
      activity: act,
      deduplicated: true,
      steps: act.steps
    };
  }

  const effectiveSourceSteps = mergeSourceSteps(priorSteps, cleanSteps, {
    isManual: sourceKey === 'manual',
    manualMode
  });

  const nextRecord = {
    source: sourceKey,
    steps: effectiveSourceSteps,
    distanceKm: Math.round((effectiveSourceSteps * 0.00075) * 10) / 10,
    activeMinutes: sourceKey === 'manual' && manualMode === 'add' && existingIdx >= 0
      ? (act.sourceRecords[existingIdx].activeMinutes || 0) + cleanMins
      : cleanMins,
    caloriesBurned: sourceKey === 'manual' && manualMode === 'add' && existingIdx >= 0
      ? (act.sourceRecords[existingIdx].caloriesBurned || 0) + cleanCals
      : cleanCals,
    syncedAt: now,
    syncHash: `${sourceKey}:${dateKey}:${effectiveSourceSteps}:${cleanMins}:${cleanCals}`
  };

  if (existingIdx >= 0) {
    act.sourceRecords[existingIdx] = nextRecord;
  } else {
    act.sourceRecords.push(nextRecord);
  }

  // Authoritative daily aggregation without overlapping double-counts.
  const authoritative = chooseAuthoritativeActivity(act.sourceRecords);
  const finalSteps = authoritative.steps;
  const primarySource = authoritative.source;

  const bestActiveMins = Math.max(0, ...act.sourceRecords.map(r => r.activeMinutes || 0));
  const bestCals = Math.max(0, ...act.sourceRecords.map(r => r.caloriesBurned || 0));

  act.steps = finalSteps;
  act.distanceKm = Math.round((finalSteps * 0.00075) * 10) / 10;
  act.activeMinutes = Math.max(act.activeMinutes || 0, bestActiveMins);
  act.caloriesBurned = Math.max(act.caloriesBurned || 0, bestCals);
  act.source = primarySource;
  act.lastSyncedAt = now;

  await act.save();

  return {
    activity: act,
    deduplicated: false,
    steps: act.steps
  };
};

/**
 * Sync real daily steps from Google Health API using user's stored OAuth access token.
 */
const syncGoogleHealthSteps = async (userId) => {
  const cfg = getGoogleConfig();
  if (!cfg.configured) {
    return {
      success: false,
      code: 'CREDENTIALS_NOT_CONFIGURED',
      message: 'Google Health API OAuth credentials are not configured in .env.'
    };
  }

  const conn = await HealthConnection.findOne({ userId });
  const g = conn?.providers?.google_health;
  if (!g?.connected || g.permissionStatus !== 'granted') {
    return {
      success: false,
      code: 'NOT_CONNECTED',
      message: 'Google Health API is not connected or permission was not granted.'
    };
  }

  const accessToken = await refreshGoogleTokenIfNeeded(conn);
  if (!accessToken) {
    return {
      success: false,
      code: 'TOKEN_REVOKED',
      message: 'Google Health authorization expired or was revoked. Please reconnect.'
    };
  }

  const profile = await Profile.findOne({ userId });
  const timezone = profile?.timezone || 'UTC';
  const dateKey = n8nWebhookService.getUserLocalDate(timezone);

  // Civil dates follow the user's profile timezone. dailyRollUp has no timezone field;
  // Google reconciles each point's recorded UTC offset inside the civil-day window.
  const [year, month, day] = dateKey.split('-').map(Number);
  const nextDay = new Date(Date.UTC(year, month - 1, day + 1));

  const startDate = { year, month, day };
  const endDate = {
    year: nextDay.getUTCFullYear(),
    month: nextDay.getUTCMonth() + 1,
    day: nextDay.getUTCDate()
  };

  try {
    const url = `${cfg.apiBaseUrl}/users/me/dataTypes/steps/dataPoints:dailyRollUp`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        range: {
          start: {
            date: startDate,
            time: { hours: 0, minutes: 0, seconds: 0, nanos: 0 }
          },
          end: {
            date: endDate,
            time: { hours: 0, minutes: 0, seconds: 0, nanos: 0 }
          }
        },
        windowSizeDays: 1
      }),
      signal: AbortSignal.timeout(10000)
    });

    if (res.status === 401 || res.status === 403) {
      g.permissionStatus = 'revoked';
      g.connected = false;
      g.syncStatus = 'revoked';
      g.lastError = `Google Health API returned HTTP ${res.status}`;
      await conn.save();
      return {
        success: false,
        code: 'PERMISSION_REVOKED',
        message: 'Google Health permissions were revoked or insufficient.'
      };
    }

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      g.syncStatus = 'error';
      g.lastError = `HTTP ${res.status}: ${errBody.slice(0, 120)}`;
      await conn.save();
      return {
        success: false,
        code: 'API_ERROR',
        message: `Google Health API returned HTTP ${res.status}.`
      };
    }

    const data = await res.json().catch(() => ({}));
    const rollupPoints = Array.isArray(data.rollupDataPoints)
      ? data.rollupDataPoints
      : [];
    const selected = selectDailyRollupSteps(rollupPoints, dateKey);
    if (!selected.matched) {
      g.syncStatus = 'error';
      g.lastError = `No daily rollup returned for ${dateKey}.`;
      await conn.save();
      return {
        success: false,
        code: 'API_ERROR',
        message: `Google Health API did not return a step rollup for ${dateKey}. Today's stored steps were left unchanged.`
      };
    }

    const syncRes = await recordSynchronizedSteps({
      userId,
      dateKey,
      sourceKey: 'google_health',
      steps: selected.steps
    });

    g.lastSyncedAt = new Date();
    g.syncStatus = 'synced';
    g.lastError = '';
    conn.lastSyncedAt = g.lastSyncedAt;
    conn.syncStatus = 'synced';
    await conn.save();

    return {
      success: true,
      source: 'Google Health API',
      date: dateKey,
      steps: syncRes.steps,
      deduplicated: syncRes.deduplicated,
      message: `Synchronized ${syncRes.steps.toLocaleString()} steps from Google Health API.`
    };
  } catch (err) {
    g.syncStatus = 'error';
    g.lastError = err.message;
    await conn.save();
    return {
      success: false,
      code: 'NETWORK_ERROR',
      message: `Google Health sync error: ${err.message}`
    };
  }
};

/**
 * Sync real daily steps from Fitbit Web API (/1/user/-/activities/steps/date/{date}/1d.json).
 */
const syncFitbitSteps = async () => ({
  success: false,
  code: 'API_SUNSET',
  message: FITBIT_SUNSET_MESSAGE
});

/**
 * Disconnects and revokes OAuth tokens for a provider cleanly.
 */
const disconnectProvider = async (userId, provider) => {
  const conn = await ensureConnectionDoc(userId);

  if (provider === 'google_health') {
    const tok = conn.providers?.google_health?.accessToken || conn.accessToken;
    if (tok) {
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(tok)}`, {
        method: 'POST',
        signal: AbortSignal.timeout(5000)
      }).catch(() => {});
    }
    conn.accessToken = null;
    conn.refreshToken = null;
    conn.isConnected = false;
    conn.permissionStatus = 'not_requested';
    conn.syncStatus = 'disconnected';
    conn.providers.google_health = { connected: false, permissionStatus: 'not_requested', syncStatus: 'disconnected' };
  } else if (provider === 'fitbit') {
    const tok = conn.providers?.fitbit?.accessToken;
    const cfg = getFitbitConfig();
    if (tok && cfg.configured) {
      const basicAuth = Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString('base64');
      await fetch('https://api.fitbit.com/oauth2/revoke', {
        method: 'POST',
        headers: { 'Authorization': `Basic ${basicAuth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: tok }),
        signal: AbortSignal.timeout(5000)
      }).catch(() => {});
    }
    conn.providers.fitbit = { connected: false, permissionStatus: 'not_requested', syncStatus: 'disconnected' };
  } else if (provider === 'health_connect') {
    conn.providers.health_connect = { connected: false, permissionStatus: 'not_requested', syncStatus: 'disconnected' };
  } else if (provider === 'native_step_counter') {
    conn.providers.native_step_counter = {
      connected: false,
      permissionStatus: 'not_requested',
      syncStatus: 'disconnected'
    };
  }

  await conn.save();
  return conn;
};

/**
 * Strips accessToken/refreshToken before sending connection status to the React frontend.
 */
const getSafeConnectionSummary = (conn) => {
  const gCfg = getGoogleConfig();
  const hc = conn?.providers?.health_connect || {};
  const gh = conn?.providers?.google_health || {};
  const fb = conn?.providers?.fitbit || {};
  const nativeSteps = conn?.providers?.native_step_counter || {};

  return {
    native_step_counter: {
      availableVia: 'NutritionHub Android Companion App',
      connected: Boolean(nativeSteps.connected),
      permissionStatus: nativeSteps.permissionStatus || 'not_requested',
      lastSyncedAt: nativeSteps.lastSyncedAt || null,
      syncStatus: nativeSteps.syncStatus || 'idle',
      deviceModel: nativeSteps.deviceModel || null,
      lastError: nativeSteps.lastError || ''
    },
    health_connect: {
      availableVia: 'Android Health Connect Companion App',
      connected: Boolean(hc.connected),
      permissionStatus: hc.permissionStatus || 'not_requested',
      lastSyncedAt: hc.lastSyncedAt || null,
      syncStatus: hc.syncStatus || 'idle',
      deviceModel: hc.deviceModel || null,
      lastError: hc.lastError || ''
    },
    google_health: {
      oauthConfigured: gCfg.configured,
      connected: Boolean(gh.connected),
      permissionStatus: gh.permissionStatus || conn?.permissionStatus || 'not_requested',
      lastSyncedAt: gh.lastSyncedAt || conn?.lastSyncedAt || null,
      syncStatus: gh.syncStatus || conn?.syncStatus || 'idle',
      lastError: gh.lastError || ''
    },
    fitbit: {
      oauthConfigured: false,
      unavailable: true,
      sunsetDate: FITBIT_SUNSET_DATE,
      availabilityMessage: FITBIT_SUNSET_MESSAGE,
      connected: Boolean(fb.connected),
      permissionStatus: 'unavailable',
      lastSyncedAt: fb.lastSyncedAt || null,
      syncStatus: 'unavailable',
      lastError: fb.lastError || ''
    }
  };
};

module.exports = {
  FITBIT_SUNSET_DATE,
  FITBIT_SUNSET_MESSAGE,
  getGoogleConfig,
  getFitbitConfig,
  createOAuthState,
  verifyOAuthState,
  getGoogleAuthUrl,
  getFitbitAuthUrl,
  ensureConnectionDoc,
  handleGoogleOAuthCallback,
  handleFitbitOAuthCallback,
  recordSynchronizedSteps,
  syncGoogleHealthSteps,
  syncFitbitSteps,
  disconnectProvider,
  getSafeConnectionSummary
};

