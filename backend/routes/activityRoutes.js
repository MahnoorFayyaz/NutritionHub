const express = require('express');
const router = express.Router();
const { authMiddleware } = require('../middleware/auth');
const { isDBReady } = require('../config/db');
const { sanitizeText, parseBoundedNumber } = require('../middleware/security');
const n8nWebhookService = require('../services/n8nWebhookService');

const HealthConnection = require('../models/HealthConnection');
const DailyActivity = require('../models/DailyActivity');
const Goal = require('../models/Goal');
const Profile = require('../models/Profile');
const healthService = require('../services/healthService');

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const VALID_HC_PERMS = new Set(['not_requested', 'granted', 'denied', 'revoked', 'unavailable']);

// Activity status & multi-provider connection summary (never returns OAuth tokens)
router.get('/status', authMiddleware, async (req, res) => {
  if (!isDBReady()) return res.status(503).json({ success: false, message: 'Database unavailable.' });

  try {
    const [conn, goalsDoc, profile] = await Promise.all([
      HealthConnection.findOne({ userId: req.user.id }).select('-accessToken -refreshToken -providers.google_health.accessToken -providers.google_health.refreshToken -providers.fitbit.accessToken -providers.fitbit.refreshToken'),
      Goal.findOne({ userId: req.user.id }),
      Profile.findOne({ userId: req.user.id })
    ]);
    const goals = goalsDoc || { dailySteps: 9000 };
    const todayStr = n8nWebhookService.getUserLocalDate(profile?.timezone || 'UTC');
    const todayActivity = await DailyActivity.findOne({ userId: req.user.id, date: todayStr }) || {
      date: todayStr,
      steps: 0,
      distanceKm: 0,
      activeMinutes: 0,
      caloriesBurned: 0,
      source: 'None',
      lastSyncedAt: null,
      sourceRecords: []
    };

    res.json({
      success: true,
      providers: healthService.getSafeConnectionSummary(conn),
      goals,
      todayActivity
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Unable to fetch activity status.' });
  }
});

// Initiate Google Health API OAuth 2.0 flow
router.get('/oauth/google/url', authMiddleware, (req, res) => {
  const authUrl = healthService.getGoogleAuthUrl(req.user.id);
  if (!authUrl) {
    return res.status(503).json({
      success: false,
      code: 'CREDENTIALS_NOT_CONFIGURED',
      message: 'Google Health API OAuth credentials (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET) are not configured in .env.'
    });
  }
  res.json({ success: true, authUrl });
});

// Fitbit Web API sunset (2026-11-02): refuse new authorization instead of calling the obsolete API.
router.get('/oauth/fitbit/url', authMiddleware, (req, res) => {
  res.status(410).json({
    success: false,
    code: 'API_SUNSET',
    message: healthService.FITBIT_SUNSET_MESSAGE
  });
});

// Trigger real sync for Google Health API or Fitbit
router.post('/sync', authMiddleware, async (req, res) => {
  if (!isDBReady()) return res.status(503).json({ success: false, message: 'Database unavailable.' });

  try {
    const provider = sanitizeText(req.body?.provider || 'google_health', 40);
    let syncResult;
    if (provider === 'fitbit') {
      syncResult = await healthService.syncFitbitSteps(req.user.id);
    } else {
      syncResult = await healthService.syncGoogleHealthSteps(req.user.id);
    }

    if (!syncResult.success) {
      const status = syncResult.code === 'API_SUNSET'
        ? 410
        : (syncResult.code === 'CREDENTIALS_NOT_CONFIGURED'
          ? 503
          : (syncResult.code === 'NOT_CONNECTED' ? 400 : 502));
      return res.status(status).json(syncResult);
    }

    n8nWebhookService.dispatchAsync(() => n8nWebhookService.evaluateFitnessMilestones(req.user.id));
    res.json(syncResult);
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to synchronize activity data.' });
  }
});

// Android Health Connect Companion App: report availability & permission status
router.post('/health-connect/status', authMiddleware, async (req, res) => {
  if (!isDBReady()) return res.status(503).json({ success: false, message: 'Database unavailable.' });

  try {
    const permissionStatus = VALID_HC_PERMS.has(req.body.permissionStatus) ? req.body.permissionStatus : 'not_requested';
    const deviceModel = sanitizeText(req.body.deviceModel || '', 120);
    const errorMessage = sanitizeText(req.body.errorMessage || '', 240);

    const conn = await healthService.ensureConnectionDoc(req.user.id);
    conn.providers.health_connect = {
      connected: permissionStatus === 'granted',
      permissionStatus,
      deviceModel: deviceModel || conn.providers.health_connect?.deviceModel || null,
      lastSyncedAt: conn.providers.health_connect?.lastSyncedAt || null,
      syncStatus: permissionStatus === 'granted' ? 'ready' : permissionStatus,
      lastError: errorMessage
    };
    await conn.save();

    res.json({
      success: true,
      healthConnect: healthService.getSafeConnectionSummary(conn).health_connect
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Unable to update Health Connect status.' });
  }
});

// Android Health Connect Companion App: sync aggregated daily steps
router.post('/health-connect/sync', authMiddleware, async (req, res) => {
  if (!isDBReady()) return res.status(503).json({ success: false, message: 'Database unavailable.' });

  try {
    const permissionStatus = VALID_HC_PERMS.has(req.body.permissionStatus) ? req.body.permissionStatus : 'granted';
    if (permissionStatus !== 'granted') {
      const conn = await healthService.ensureConnectionDoc(req.user.id);
      conn.providers.health_connect.connected = false;
      conn.providers.health_connect.permissionStatus = permissionStatus;
      conn.providers.health_connect.syncStatus = permissionStatus;
      await conn.save();
      return res.status(403).json({
        success: false,
        permissionStatus,
        message: `Android Health Connect step permission is ${permissionStatus}.`
      });
    }

    const steps = parseBoundedNumber(req.body.steps, { min: 0, max: 200000, fallback: null });
    const activeMinutes = parseBoundedNumber(req.body.activeMinutes, { min: 0, max: 1440, fallback: 0 });
    const caloriesBurned = parseBoundedNumber(req.body.caloriesBurned, { min: 0, max: 15000, fallback: 0 });
    if (steps === null || activeMinutes === null || caloriesBurned === null) {
      return res.status(400).json({ success: false, message: 'Invalid step or activity metric values.' });
    }

    const profile = await Profile.findOne({ userId: req.user.id });
    const defaultDate = n8nWebhookService.getUserLocalDate(profile?.timezone || 'UTC');
    const dateKey = DATE_REGEX.test(req.body.date || '') ? req.body.date : defaultDate;
    const deviceModel = sanitizeText(req.body.deviceModel || 'Android Device', 120);

    const syncRes = await healthService.recordSynchronizedSteps({
      userId: req.user.id,
      dateKey,
      sourceKey: 'health_connect',
      steps,
      activeMinutes,
      caloriesBurned
    });

    const conn = await healthService.ensureConnectionDoc(req.user.id);
    conn.providers.health_connect = {
      connected: true,
      permissionStatus: 'granted',
      deviceModel,
      lastSyncedAt: new Date(),
      syncStatus: 'synced',
      lastError: ''
    };
    await conn.save();

    if (!syncRes.deduplicated) {
      n8nWebhookService.dispatchAsync(() => n8nWebhookService.evaluateFitnessMilestones(req.user.id));
    }

    res.json({
      success: true,
      source: 'Android Health Connect',
      date: dateKey,
      steps: syncRes.steps,
      deduplicated: syncRes.deduplicated,
      message: `Synchronized ${syncRes.steps.toLocaleString()} steps from Android Health Connect.`
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Unable to sync Health Connect steps.' });
  }
});

// Android built-in hardware step counter: report opt-in tracking status
router.post('/native-steps/status', authMiddleware, async (req, res) => {
  if (!isDBReady()) return res.status(503).json({ success: false, message: 'Database unavailable.' });

  try {
    const permissionStatus = VALID_HC_PERMS.has(req.body.permissionStatus)
      ? req.body.permissionStatus
      : 'not_requested';
    const trackingEnabled = req.body.trackingEnabled === true;
    const deviceModel = sanitizeText(req.body.deviceModel || '', 120);
    const errorMessage = sanitizeText(req.body.errorMessage || '', 240);

    const conn = await healthService.ensureConnectionDoc(req.user.id);
    conn.providers.native_step_counter = {
      connected: permissionStatus === 'granted' && trackingEnabled,
      permissionStatus,
      deviceModel: deviceModel || conn.providers.native_step_counter?.deviceModel || null,
      lastSyncedAt: conn.providers.native_step_counter?.lastSyncedAt || null,
      syncStatus: trackingEnabled && permissionStatus === 'granted'
        ? 'ready'
        : (trackingEnabled ? permissionStatus : 'paused'),
      lastError: errorMessage
    };
    await conn.save();

    res.json({
      success: true,
      nativeStepCounter: healthService.getSafeConnectionSummary(conn).native_step_counter
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Unable to update native step-counter status.' });
  }
});

// Android built-in hardware step counter: synchronize daily step total
router.post('/native-steps/sync', authMiddleware, async (req, res) => {
  if (!isDBReady()) return res.status(503).json({ success: false, message: 'Database unavailable.' });

  try {
    const permissionStatus = VALID_HC_PERMS.has(req.body.permissionStatus)
      ? req.body.permissionStatus
      : 'not_requested';

    if (permissionStatus !== 'granted') {
      return res.status(403).json({
        success: false,
        permissionStatus,
        message: 'Activity Recognition permission is required for automatic step synchronization.'
      });
    }

    const steps = parseBoundedNumber(req.body.steps, {
      min: 0,
      max: 200000,
      fallback: null
    });

    if (steps === null) {
      return res.status(400).json({
        success: false,
        message: 'A valid daily step total (0-200000) is required.'
      });
    }

    const profile = await Profile.findOne({ userId: req.user.id });
    const defaultDate = n8nWebhookService.getUserLocalDate(profile?.timezone || 'UTC');
    const dateKey = DATE_REGEX.test(req.body.date || '') ? req.body.date : defaultDate;
    const deviceModel = sanitizeText(req.body.deviceModel || 'Android Device', 120);

    const syncRes = await healthService.recordSynchronizedSteps({
      userId: req.user.id,
      dateKey,
      sourceKey: 'native_step_counter',
      steps,
      activeMinutes: 0,
      caloriesBurned: 0
    });

    const conn = await healthService.ensureConnectionDoc(req.user.id);
    conn.providers.native_step_counter = {
      connected: true,
      permissionStatus: 'granted',
      deviceModel,
      lastSyncedAt: new Date(),
      syncStatus: 'synced',
      lastError: ''
    };
    await conn.save();

    if (!syncRes.deduplicated) {
      n8nWebhookService.dispatchAsync(() =>
        n8nWebhookService.evaluateFitnessMilestones(req.user.id)
      );
    }

    res.json({
      success: true,
      source: 'Android Built-in Step Counter',
      date: dateKey,
      steps: syncRes.steps,
      deduplicated: syncRes.deduplicated,
      message: `Synchronized ${syncRes.steps.toLocaleString()} steps from the Android built-in step counter.`
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Unable to synchronize Android step-counter data.'
    });
  }
});

// Manual step entry fallback
router.post('/manual', authMiddleware, async (req, res) => {
  if (!isDBReady()) return res.status(503).json({ success: false, message: 'Database unavailable.' });

  try {
    const steps = parseBoundedNumber(req.body.steps, { min: 0, max: 200000, fallback: null });
    const activeMinutes = parseBoundedNumber(req.body.activeMinutes, { min: 0, max: 1440, fallback: 0 });
    const caloriesBurned = parseBoundedNumber(req.body.caloriesBurned, { min: 0, max: 15000, fallback: 0 });
    const mode = req.body.mode === 'add' ? 'add' : 'replace';

    if (steps === null || activeMinutes === null || caloriesBurned === null) {
      return res.status(400).json({ success: false, message: 'Valid steps (0-200000) and activity values are required.' });
    }

    const profile = await Profile.findOne({ userId: req.user.id });
    const defaultDate = n8nWebhookService.getUserLocalDate(profile?.timezone || 'UTC');
    const dateKey = DATE_REGEX.test(req.body.date || '') ? req.body.date : defaultDate;

    const syncRes = await healthService.recordSynchronizedSteps({
      userId: req.user.id,
      dateKey,
      sourceKey: 'manual',
      steps,
      activeMinutes,
      caloriesBurned,
      manualMode: mode
    });

    n8nWebhookService.dispatchAsync(() => n8nWebhookService.evaluateFitnessMilestones(req.user.id));

    res.json({
      success: true,
      date: dateKey,
      steps: syncRes.steps,
      activity: syncRes.activity,
      message: `Recorded ${syncRes.steps.toLocaleString()} steps manually.`
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to save manual steps.' });
  }
});

// Disconnect & revoke provider
router.post('/disconnect', authMiddleware, async (req, res) => {
  if (!isDBReady()) return res.status(503).json({ success: false, message: 'Database unavailable.' });

  try {
    const provider = sanitizeText(req.body.provider || 'google_health', 40);
    if (!['google_health', 'fitbit', 'health_connect', 'native_step_counter'].includes(provider)) {
      return res.status(400).json({ success: false, message: 'Unsupported health provider.' });
    }
    const conn = await healthService.disconnectProvider(req.user.id, provider);
    res.json({
      success: true,
      providers: healthService.getSafeConnectionSummary(conn),
      message: `Disconnected ${provider}.`
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Unable to disconnect provider.' });
  }
});

// Activity history (30 days)
router.get('/history', authMiddleware, async (req, res) => {
  if (!isDBReady()) return res.status(503).json({ success: false, message: 'Database unavailable.' });

  try {
    const history = await DailyActivity.find({ userId: req.user.id })
      .sort({ date: -1 })
      .limit(30);

    res.json({ success: true, history });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Unable to load activity history.' });
  }
});

module.exports = router;


