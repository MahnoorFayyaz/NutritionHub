/**
 * Centralized Outbound n8n Webhook Service
 * Architecture: NutritionHub Backend -> n8n -> WAHA -> WhatsApp
 * Enforces opt-in consent, phone validation, persistent NotificationLog deduplication,
 * shared-secret authentication (X-N8N-Secret), and non-blocking async execution.
 */

const Profile = require('../models/Profile');
const Goal = require('../models/Goal');
const DailyActivity = require('../models/DailyActivity');
const Meal = require('../models/Meal');
const NotificationPreference = require('../models/NotificationPreference');
const NotificationLog = require('../models/NotificationLog');
const { isDBReady } = require('../config/db');
const { normalizePhoneE164, maskPhone, isValidTimezone } = require('../middleware/security');

const VALID_EVENTS = new Set([
  'user.registered',
  'food.no_food_logged_today',
  'calorie.limit_exceeded',
  'fitness.milestone_achieved'
]);

const getN8nConfig = () => {
  const baseUrl = (process.env.N8N_BASE_URL || 'http://localhost:5678').replace(/\/+$/, '');
  const webhookUrl = process.env.N8N_WEBHOOK_URL || `${baseUrl}/webhook/nutritionhub-events`;
  const webhookSecret = process.env.N8N_WEBHOOK_SECRET || process.env.N8N_API_KEY || '';
  const timeoutMs = Number(process.env.N8N_TIMEOUT_MS) || 8000;
  return { baseUrl, webhookUrl, webhookSecret, timeoutMs };
};

const isN8nWebhookConfigured = () => {
  const { webhookUrl, webhookSecret } = getN8nConfig();
  return Boolean(
    webhookUrl &&
    webhookSecret &&
    webhookSecret !== 'your_n8n_security_token' &&
    webhookSecret !== 'your_n8n_webhook_secret'
  );
};

/**
 * Computes YYYY-MM-DD in the user's configured timezone (falls back safely to UTC).
 */
const getUserLocalDate = (timezone = 'UTC', date = new Date()) => {
  const tz = isValidTimezone(timezone) ? timezone.trim() : 'UTC';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date);
};

/**
 * Computes HH:MM (24h) in the user's configured timezone.
 */
const getUserLocalTimeHHMM = (timezone = 'UTC', date = new Date()) => {
  const tz = isValidTimezone(timezone) ? timezone.trim() : 'UTC';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(date);
};

/**
 * Checks connectivity to local n8n instance without exposing secrets.
 */
const checkN8nStatus = async () => {
  const { baseUrl, timeoutMs } = getN8nConfig();
  try {
    const res = await fetch(`${baseUrl}/healthz`, {
      method: 'GET',
      signal: AbortSignal.timeout(timeoutMs)
    });
    return {
      configured: isN8nWebhookConfigured(),
      online: res.ok,
      statusCode: res.status
    };
  } catch (error) {
    return {
      configured: isN8nWebhookConfigured(),
      online: false,
      error: error.name === 'TimeoutError' ? 'n8n health check timed out.' : error.message
    };
  }
};

/**
 * Validates, deduplicates, and sends an authenticated event payload to n8n.
 * Note: HTTP acceptance by n8n means `queued_to_n8n`, NOT `delivered`.
 */
const sendEventToN8n = async ({
  userId,
  eventType,
  dedupeKey,
  milestoneId = null,
  dateKey,
  phone,
  consentGranted,
  preferenceEnabled = true,
  message,
  data = {}
}) => {
  if (!userId || !VALID_EVENTS.has(eventType) || !dedupeKey || !dateKey) {
    return { acceptedByWebhook: false, delivered: false, skipped: true, reason: 'Invalid event payload fields.' };
  }

  if (consentGranted !== true || preferenceEnabled !== true) {
    return { acceptedByWebhook: false, delivered: false, skipped: true, reason: 'User has not opted in or disabled this reminder.' };
  }

  const normalizedPhone = normalizePhoneE164(phone || '');
  if (!normalizedPhone) {
    return { acceptedByWebhook: false, delivered: false, skipped: true, reason: 'Missing or invalid WhatsApp phone number.' };
  }

  if (typeof message !== 'string' || !message.trim()) {
    return { acceptedByWebhook: false, delivered: false, skipped: true, reason: 'Empty notification message.' };
  }

  const { webhookUrl, webhookSecret, timeoutMs } = getN8nConfig();
  if (!isN8nWebhookConfigured()) {
    return { acceptedByWebhook: false, delivered: false, skipped: true, reason: 'N8N_WEBHOOK_SECRET or N8N_WEBHOOK_URL is not configured.' };
  }

  let logRecord = null;

  if (isDBReady()) {
    const existing = await NotificationLog.findOne({ userId, dedupeKey });
    if (existing && ['pending', 'queued_to_n8n', 'delivered'].includes(existing.status)) {
      return {
        acceptedByWebhook: false,
        delivered: existing.status === 'delivered',
        skipped: true,
        duplicate: true,
        reason: `Duplicate event suppressed (${dedupeKey}).`
      };
    }

    try {
      if (existing && existing.status === 'failed') {
        existing.status = 'pending';
        existing.errorMessage = '';
        await existing.save();
        logRecord = existing;
      } else {
        logRecord = await NotificationLog.create({
          userId,
          eventType,
          dedupeKey,
          milestoneId,
          dateKey,
          status: 'pending',
          recipientMasked: maskPhone(normalizedPhone),
          metadata: data
        });
      }
    } catch (err) {
      if (err && err.code === 11000) {
        return {
          acceptedByWebhook: false,
          delivered: false,
          skipped: true,
          duplicate: true,
          reason: `Concurrent duplicate suppressed (${dedupeKey}).`
        };
      }
      throw err;
    }
  }

  const payload = {
    eventType,
    eventId: logRecord ? String(logRecord._id) : `${eventType}_${Date.now()}`,
    dedupeKey,
    milestoneId,
    timestamp: new Date().toISOString(),
    userId: String(userId),
    recipient: {
      phone: normalizedPhone,
      consent: true
    },
    message: message.trim(),
    data
  };

  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-N8N-Secret': webhookSecret
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs)
    });

    if (!res.ok) {
      const errMsg = `n8n webhook rejected request with HTTP ${res.status}`;
      console.warn(`[NutritionHub n8n] ${errMsg} (${eventType})`);
      if (logRecord) {
        logRecord.status = 'failed';
        logRecord.n8nStatusCode = res.status;
        logRecord.errorMessage = errMsg;
        await logRecord.save();
      }
      return {
        acceptedByWebhook: false,
        delivered: false,
        statusCode: res.status,
        error: errMsg
      };
    }

    if (logRecord) {
      logRecord.status = 'queued_to_n8n';
      logRecord.n8nStatusCode = res.status;
      await logRecord.save();
    }

    return {
      acceptedByWebhook: true,
      delivered: false, // Delivery is only confirmed after WAHA completes transmission
      status: 'queued_to_n8n',
      statusCode: res.status,
      eventId: payload.eventId
    };
  } catch (error) {
    const errMsg = error.name === 'TimeoutError'
      ? 'n8n webhook request timed out.'
      : `n8n webhook connection error: ${error.message}`;
    console.warn(`[NutritionHub n8n] ${errMsg} (${eventType})`);

    if (logRecord) {
      logRecord.status = 'failed';
      logRecord.errorMessage = errMsg;
      await logRecord.save();
    }

    return {
      acceptedByWebhook: false,
      delivered: false,
      error: errMsg
    };
  }
};

/**
 * Run async notification logic without blocking the main HTTP response.
 */
const dispatchAsync = (taskFn) => {
  setImmediate(async () => {
    try {
      await taskFn();
    } catch (err) {
      console.error('[NutritionHub Async Event Error]', err.message);
    }
  });
};

/**
 * Event 1: user.registered
 */
const triggerUserRegisteredEvent = async (userId) => {
  if (!isDBReady()) return { skipped: true, reason: 'Database unavailable.' };

  const [profile, pref] = await Promise.all([
    Profile.findOne({ userId }),
    NotificationPreference.findOne({ userId })
  ]);

  if (!pref || !pref.whatsappOptIn) {
    return { skipped: true, reason: 'User has not opted in to WhatsApp notifications.' };
  }

  const firstName = profile?.fullName ? profile.fullName.split(' ')[0] : 'there';
  const localDate = getUserLocalDate(profile?.timezone || pref?.timezone || 'UTC');

  return sendEventToN8n({
    userId,
    eventType: 'user.registered',
    dedupeKey: `user.registered:${userId}`,
    dateKey: localDate,
    phone: pref.whatsappNumber,
    consentGranted: pref.whatsappOptIn === true,
    preferenceEnabled: true,
    message: `Welcome to NutritionHub, ${firstName}! 🌿 Your wellness dashboard is ready. We'll only send reminders based on your preferences.`,
    data: {
      fullName: profile?.fullName || '',
      timezone: profile?.timezone || pref?.timezone || 'UTC'
    }
  });
};

/**
 * Event 3: calorie.limit_exceeded
 */
const evaluateCalorieLimitExceeded = async (userId) => {
  if (!isDBReady()) return { skipped: true, reason: 'Database unavailable.' };

  const [profile, pref, goal] = await Promise.all([
    Profile.findOne({ userId }),
    NotificationPreference.findOne({ userId }),
    Goal.findOne({ userId })
  ]);

  if (!pref || !pref.whatsappOptIn || pref.calorieLimitAlert === false) {
    return { skipped: true, reason: 'Calorie limit alert disabled or no WhatsApp opt-in.' };
  }

  const timezone = profile?.timezone || pref?.timezone || 'UTC';
  const localDate = getUserLocalDate(timezone);
  const dailyTarget = Number(goal?.dailyCalories) || 1900;

  const meals = await Meal.find({ userId, date: localDate });
  const totalCalories = meals.reduce((sum, m) => sum + (Number(m.calories) || 0), 0);

  if (totalCalories <= dailyTarget) {
    return { skipped: true, reason: 'Daily calorie target not exceeded.' };
  }

  const firstName = profile?.fullName ? profile.fullName.split(' ')[0] : 'there';
  const overBy = totalCalories - dailyTarget;

  return sendEventToN8n({
    userId,
    eventType: 'calorie.limit_exceeded',
    dedupeKey: `calorie.limit_exceeded:${userId}:${localDate}`,
    dateKey: localDate,
    phone: pref.whatsappNumber,
    consentGranted: pref.whatsappOptIn === true,
    preferenceEnabled: pref.calorieLimitAlert !== false,
    message: `Heads up, ${firstName}: today's logged intake (${totalCalories.toLocaleString()} kcal) is ${overBy.toLocaleString()} kcal above your ${dailyTarget.toLocaleString()} kcal target on NutritionHub. Consider a light dinner or an evening walk to stay balanced.`,
    data: {
      totalCalories,
      dailyTarget,
      overBy,
      date: localDate
    }
  });
};

/**
 * Event 4: fitness.milestone_achieved
 * Supports distinct milestone identifiers (daily_steps_goal, active_minutes_30, habit_streak_*).
 */
const evaluateFitnessMilestones = async (userId, { habit = null } = {}) => {
  if (!isDBReady()) return [];

  const [profile, pref, goal] = await Promise.all([
    Profile.findOne({ userId }),
    NotificationPreference.findOne({ userId }),
    Goal.findOne({ userId })
  ]);

  if (!pref || !pref.whatsappOptIn || pref.achievementAlerts === false) {
    return [];
  }

  const timezone = profile?.timezone || pref?.timezone || 'UTC';
  const localDate = getUserLocalDate(timezone);
  const firstName = profile?.fullName ? profile.fullName.split(' ')[0] : 'there';
  const results = [];

  const act = await DailyActivity.findOne({ userId, date: localDate });
  const stepTarget = Number(goal?.dailySteps) || 9000;

  if (act && act.steps >= stepTarget) {
    results.push(await sendEventToN8n({
      userId,
      eventType: 'fitness.milestone_achieved',
      milestoneId: 'daily_steps_goal',
      dedupeKey: `fitness.milestone_achieved:${userId}:daily_steps_goal:${localDate}`,
      dateKey: localDate,
      phone: pref.whatsappNumber,
      consentGranted: true,
      preferenceEnabled: true,
      message: `🎉 Milestone achieved, ${firstName}! You reached ${act.steps.toLocaleString()} steps today and hit your ${stepTarget.toLocaleString()} step goal on NutritionHub!`,
      data: { milestoneId: 'daily_steps_goal', steps: act.steps, target: stepTarget, date: localDate }
    }));
  }

  if (act && act.activeMinutes >= 30) {
    results.push(await sendEventToN8n({
      userId,
      eventType: 'fitness.milestone_achieved',
      milestoneId: 'active_minutes_30',
      dedupeKey: `fitness.milestone_achieved:${userId}:active_minutes_30:${localDate}`,
      dateKey: localDate,
      phone: pref.whatsappNumber,
      consentGranted: true,
      preferenceEnabled: true,
      message: `💪 Active milestone unlocked, ${firstName}! You've logged ${act.activeMinutes} active minutes today on NutritionHub.`,
      data: { milestoneId: 'active_minutes_30', activeMinutes: act.activeMinutes, target: 30, date: localDate }
    }));
  }

  if (habit && [7, 14, 21, 30, 60, 90].includes(Number(habit.streak))) {
    const milestoneId = `habit_streak_${habit._id}_${habit.streak}`;
    results.push(await sendEventToN8n({
      userId,
      eventType: 'fitness.milestone_achieved',
      milestoneId,
      dedupeKey: `fitness.milestone_achieved:${userId}:${milestoneId}`,
      dateKey: localDate,
      phone: pref.whatsappNumber,
      consentGranted: true,
      preferenceEnabled: true,
      message: `🔥 Habit streak milestone, ${firstName}! You reached a ${habit.streak}-day streak for "${habit.name}" on NutritionHub!`,
      data: { milestoneId, habitName: habit.name, streak: habit.streak }
    }));
  }

  return results;
};

module.exports = {
  getN8nConfig,
  isN8nWebhookConfigured,
  getUserLocalDate,
  getUserLocalTimeHHMM,
  checkN8nStatus,
  sendEventToN8n,
  dispatchAsync,
  triggerUserRegisteredEvent,
  evaluateCalorieLimitExceeded,
  evaluateFitnessMilestones
};
