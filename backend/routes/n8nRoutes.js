const express = require('express');
const router = express.Router();
const { n8nAuthMiddleware, OBJECT_ID_REGEX } = require('../middleware/auth');
const { createRateLimiter, normalizePhoneE164, maskPhone } = require('../middleware/security');
const { isDBReady } = require('../config/db');
const NotificationPreference = require('../models/NotificationPreference');
const NotificationLog = require('../models/NotificationLog');
const automationService = require('../services/automationService');
const { buildDailyTips } = require('../services/dailyHealthTipsService');
const wahaService = require('../services/wahaService');

const n8nRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 60,
  keyPrefix: 'n8n',
  message: 'n8n rate limit exceeded.'
});

// All /api/n8n/* endpoints require shared API key authentication and rate limiting
router.use(n8nRateLimiter, n8nAuthMiddleware);

/**
 * Scenario: Daily no-food-logged-today check (supports ?respectTime=true for hourly cron)
 */
router.get('/check-calorie-reminders', async (req, res) => {
  try {
    const respectTime = req.query.respectTime === 'true';
    const reminders = await automationService.checkUnloggedCalorieReminders({ respectTime });
    res.json({
      success: true,
      scenario: 'food.no_food_logged_today',
      timestamp: new Date().toISOString(),
      eligibleUsersCount: reminders.length,
      reminders
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/**
 * Scenario: Step deficit reminders
 */
router.get('/check-activity-reminders', async (req, res) => {
  try {
    const reminders = await automationService.checkActivityReminders();
    res.json({
      success: true,
      scenario: 'activity.reminder',
      eligibleUsersCount: reminders.length,
      reminders
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/**
 * Scenario: Hydration reminders
 */
router.get('/check-hydration-reminders', async (req, res) => {
  try {
    const reminders = await automationService.checkHydrationReminders();
    res.json({
      success: true,
      scenario: 'hydration.reminder',
      eligibleUsersCount: reminders.length,
      reminders
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/**
 * Scenario: Inactivity detection
 */
router.get('/check-inactivity', async (req, res) => {
  try {
    const nudges = await automationService.checkInactivityReminders();
    res.json({
      success: true,
      scenario: 'inactivity.reminder',
      eligibleUsersCount: nudges.length,
      nudges
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/**
 * Scenario: Weekly report digest
 */
router.get('/weekly-reports', async (req, res) => {
  try {
    const dispatches = await automationService.checkWeeklyReportsToDispatch();
    res.json({
      success: true,
      scenario: 'weekly.report',
      eligibleUsersCount: dispatches.length,
      reports: dispatches
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/**
 * Scenario: Goal achievement celebration
 */
router.get('/achievement-alerts', async (req, res) => {
  try {
    const alerts = await automationService.checkGoalAchievements();
    res.json({
      success: true,
      scenario: 'fitness.milestone_achieved',
      eligibleUsersCount: alerts.length,
      alerts
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/**
 * Records final WAHA delivery outcome from n8n workflows and prevents duplicate sends.
 */
router.post('/delivery-status', async (req, res) => {
  if (!isDBReady()) return res.status(503).json({ success: false, message: 'Database unavailable.' });

  try {
    const { eventId, userId, eventType, dedupeKey, milestoneId, dateKey, status, errorMessage } = req.body;
    const allowedStatuses = new Set(['queued_to_n8n', 'delivered', 'failed', 'skipped']);
    if (!allowedStatuses.has(status)) {
      return res.status(400).json({ success: false, message: 'Invalid delivery status.' });
    }

    if (eventId && OBJECT_ID_REGEX.test(String(eventId))) {
      const updated = await NotificationLog.findByIdAndUpdate(
        eventId,
        { status, ...(errorMessage ? { errorMessage: String(errorMessage).slice(0, 300) } : {}) },
        { new: true }
      );
      if (updated) {
        return res.json({ success: true, log: updated });
      }
    }

    if (!userId || !OBJECT_ID_REGEX.test(String(userId)) || !eventType || !dedupeKey || !dateKey) {
      return res.status(400).json({ success: false, message: 'Missing required notification log fields.' });
    }

    const log = await NotificationLog.findOneAndUpdate(
      { userId, dedupeKey },
      {
        userId,
        eventType,
        dedupeKey,
        milestoneId: milestoneId || null,
        dateKey,
        status,
        errorMessage: errorMessage ? String(errorMessage).slice(0, 300) : ''
      },
      { upsert: true, new: true }
    );

    res.json({ success: true, log });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to record delivery status.' });
  }
});

/**
 * Authenticated backend-assisted reminder dispatch via WAHA.
 * Requires valid userId with explicit opt-in consent and deduplicates before sending.
 */
router.post('/send-reminder', async (req, res) => {
  if (!isDBReady()) return res.status(503).json({ success: false, message: 'Database unavailable.' });

  try {
    const { userId, message, eventType = 'food.no_food_logged_today', dedupeKey, dateKey } = req.body;
    if (!userId || !OBJECT_ID_REGEX.test(String(userId)) || !message || !dedupeKey || !dateKey) {
      return res.status(400).json({ success: false, message: 'Missing valid userId, message, dedupeKey, or dateKey.' });
    }

    const pref = await NotificationPreference.findOne({ userId });
    if (!pref || !pref.whatsappOptIn) {
      return res.status(403).json({ success: false, delivered: false, message: 'User has not opted in to WhatsApp notifications.' });
    }

    const phone = normalizePhoneE164(pref.whatsappNumber);
    if (!phone) {
      return res.status(400).json({ success: false, delivered: false, message: 'User does not have a valid WhatsApp phone number.' });
    }

    const existing = await NotificationLog.findOne({ userId, dedupeKey });
    if (existing && ['pending', 'queued_to_n8n', 'delivered'].includes(existing.status)) {
      return res.json({ success: true, duplicate: true, delivered: existing.status === 'delivered', message: 'Duplicate notification suppressed.' });
    }

    const result = await wahaService.sendWahaMessage(phone, message);
    await NotificationLog.findOneAndUpdate(
      { userId, dedupeKey },
      {
        userId,
        eventType,
        dedupeKey,
        dateKey,
        status: result.delivered ? 'delivered' : 'failed',
        recipientMasked: maskPhone(phone),
        errorMessage: result.error || ''
      },
      { upsert: true }
    );

    return res.status(result.delivered ? 200 : 502).json(result);
  } catch (err) {
    res.status(500).json({ success: false, delivered: false, message: 'Failed to dispatch reminder.' });
  }
});


/**
 * Daily featured health tip for the Instagram content preparation workflow.
 * Protected by the existing n8n API-key middleware and rate limiter.
 */
router.get('/daily-instagram-tip', async (req, res) => {
  try {
    const dateKey = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Karachi'
    }).format(new Date());

    const { featured } = buildDailyTips(dateKey);

    return res.json({
      success: true,
      date: dateKey,
      tip: {
        id: featured.id,
        category: featured.category,
        title: featured.title,
        body: featured.body
      }
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: 'Unable to retrieve the daily Instagram tip.'
    });
  }
});

module.exports = router;
