/**
 * n8n Scheduled Automation Evaluation Service
 * Evaluates wellness rules against MongoDB truth while enforcing
 * explicit opt-in consent, phone validation, user timezones, and NotificationLog deduplication.
 */

const Profile = require('../models/Profile');
const Goal = require('../models/Goal');
const DailyActivity = require('../models/DailyActivity');
const Meal = require('../models/Meal');
const WaterLog = require('../models/WaterLog');
const NotificationPreference = require('../models/NotificationPreference');
const NotificationLog = require('../models/NotificationLog');
const WeeklyReport = require('../models/WeeklyReport');
const { isDBReady } = require('../config/db');
const { normalizePhoneE164, maskPhone } = require('../middleware/security');
const { getUserLocalDate, getUserLocalTimeHHMM } = require('./n8nWebhookService');

const isAlreadySent = async (userId, dedupeKey) => {
  if (!isDBReady()) return false;
  const existing = await NotificationLog.findOne({ userId, dedupeKey });
  return Boolean(existing && ['pending', 'queued_to_n8n', 'delivered'].includes(existing.status));
};

/**
 * Checks if user's current local HH:MM is at or past their preferred HH:MM reminder time
 * (within the same hour window when respectTime=true).
 */
const matchesScheduledWindow = (localHHMM, targetHHMM = '20:00') => {
  const [curH, curM] = localHHMM.split(':').map(Number);
  const [tgtH, tgtM] = (targetHHMM || '20:00').split(':').map(Number);
  if (!Number.isFinite(curH) || !Number.isFinite(tgtH)) return true;
  const curTotal = curH * 60 + (curM || 0);
  const tgtTotal = tgtH * 60 + (tgtM || 0);
  return curTotal >= tgtTotal && curTotal < tgtTotal + 60;
};

/**
 * Scenario: food.no_food_logged_today
 * Detects opted-in users with valid phone numbers who have 0 meals logged in their local day.
 */
const checkUnloggedCalorieReminders = async ({ respectTime = false } = {}) => {
  if (!isDBReady()) return [];

  const prefs = await NotificationPreference.find({
    whatsappOptIn: true,
    calorieReminder: true
  });

  const reminders = [];

  for (const pref of prefs) {
    const userId = pref.userId;
    if (!userId) continue;

    const phone = normalizePhoneE164(pref.whatsappNumber);
    if (!phone) continue;

    const profile = await Profile.findOne({ userId });
    const timezone = profile?.timezone || pref.timezone || 'UTC';
    const localDate = getUserLocalDate(timezone);
    const localHHMM = getUserLocalTimeHHMM(timezone);

    if (respectTime && !matchesScheduledWindow(localHHMM, pref.calorieReminderTime)) {
      continue;
    }

    const dedupeKey = `food.no_food_logged_today:${userId}:${localDate}`;
    if (await isAlreadySent(userId, dedupeKey)) {
      continue;
    }

    const mealCount = await Meal.countDocuments({ userId, date: localDate });
    if (mealCount === 0) {
      const firstName = profile?.fullName ? profile.fullName.split(' ')[0] : 'there';
      const message = `Hi ${firstName}! 🥗 You haven't logged any meals today on NutritionHub. Take a moment to record your food intake so your daily goals stay accurate.`;

      reminders.push({
        eventType: 'food.no_food_logged_today',
        userId: String(userId),
        dedupeKey,
        dateKey: localDate,
        timezone,
        localTime: localHHMM,
        scheduledTime: pref.calorieReminderTime || '20:00',
        name: profile?.fullName || 'Member',
        whatsappNumber: phone,
        recipientMasked: maskPhone(phone),
        consent: true,
        condition: '0 calories logged today',
        message
      });
    }
  }

  return reminders;
};

/**
 * Scenario: Step deficit reminders
 */
const checkActivityReminders = async () => {
  if (!isDBReady()) return [];

  const prefs = await NotificationPreference.find({
    whatsappOptIn: true,
    activityReminder: true
  });

  const reminders = [];

  for (const pref of prefs) {
    const userId = pref.userId;
    if (!userId) continue;

    const phone = normalizePhoneE164(pref.whatsappNumber);
    if (!phone) continue;

    const [profile, goal] = await Promise.all([
      Profile.findOne({ userId }),
      Goal.findOne({ userId })
    ]);

    const timezone = profile?.timezone || pref.timezone || 'UTC';
    const localDate = getUserLocalDate(timezone);
    const dedupeKey = `activity.reminder:${userId}:${localDate}`;
    if (await isAlreadySent(userId, dedupeKey)) continue;

    const targetSteps = goal?.dailySteps || 9000;
    const act = await DailyActivity.findOne({ userId, date: localDate });
    const currentSteps = act?.steps || 0;

    if (currentSteps < targetSteps) {
      const firstName = profile?.fullName ? profile.fullName.split(' ')[0] : 'there';
      const remaining = targetSteps - currentSteps;

      reminders.push({
        eventType: 'activity.reminder',
        userId: String(userId),
        dedupeKey,
        dateKey: localDate,
        name: profile?.fullName || 'Member',
        whatsappNumber: phone,
        consent: true,
        currentSteps,
        goal: targetSteps,
        remainingSteps: remaining,
        message: `Hey ${firstName}! 👟 You're at ${currentSteps.toLocaleString()} steps today on NutritionHub. A short walk will bring you ${remaining.toLocaleString()} steps closer to your ${targetSteps.toLocaleString()} goal!`
      });
    }
  }

  return reminders;
};

/**
 * Scenario: Hydration reminders
 */
const checkHydrationReminders = async () => {
  if (!isDBReady()) return [];

  const prefs = await NotificationPreference.find({
    whatsappOptIn: true,
    hydrationReminder: true
  });

  const reminders = [];

  for (const pref of prefs) {
    const userId = pref.userId;
    if (!userId) continue;

    const phone = normalizePhoneE164(pref.whatsappNumber);
    if (!phone) continue;

    const [profile, goal] = await Promise.all([
      Profile.findOne({ userId }),
      Goal.findOne({ userId })
    ]);

    const timezone = profile?.timezone || pref.timezone || 'UTC';
    const localDate = getUserLocalDate(timezone);
    const dedupeKey = `hydration.reminder:${userId}:${localDate}`;
    if (await isAlreadySent(userId, dedupeKey)) continue;

    const targetMl = goal?.dailyWaterMl || 2000;
    const logs = await WaterLog.find({ userId, date: localDate });
    const currentMl = logs.reduce((sum, log) => sum + log.amountMl, 0);

    if (currentMl < targetMl) {
      const firstName = profile?.fullName ? profile.fullName.split(' ')[0] : 'there';
      const glasses = Math.floor(currentMl / 250);
      const targetGlasses = Math.floor(targetMl / 250);

      reminders.push({
        eventType: 'hydration.reminder',
        userId: String(userId),
        dedupeKey,
        dateKey: localDate,
        name: profile?.fullName || 'Member',
        whatsappNumber: phone,
        consent: true,
        currentGlasses: glasses,
        targetGlasses,
        message: `Stay refreshed, ${firstName}! 💧 You've logged ${glasses} of ${targetGlasses} glasses today on NutritionHub.`
      });
    }
  }

  return reminders;
};

/**
 * Scenario: Inactivity detection
 */
const checkInactivityReminders = async () => {
  if (!isDBReady()) return [];

  const prefs = await NotificationPreference.find({
    whatsappOptIn: true,
    inactivityReminder: true
  });

  const reminders = [];

  for (const pref of prefs) {
    const userId = pref.userId;
    if (!userId) continue;

    const phone = normalizePhoneE164(pref.whatsappNumber);
    if (!phone) continue;

    const profile = await Profile.findOne({ userId });
    const timezone = profile?.timezone || pref.timezone || 'UTC';
    const localDate = getUserLocalDate(timezone);
    const dedupeKey = `inactivity.reminder:${userId}:${localDate}`;
    if (await isAlreadySent(userId, dedupeKey)) continue;

    const act = await DailyActivity.findOne({ userId, date: localDate });
    if (!act || act.activeMinutes < 20) {
      const firstName = profile?.fullName ? profile.fullName.split(' ')[0] : 'there';
      reminders.push({
        eventType: 'inactivity.reminder',
        userId: String(userId),
        dedupeKey,
        dateKey: localDate,
        name: profile?.fullName || 'Member',
        whatsappNumber: phone,
        consent: true,
        activeMinutes: act?.activeMinutes || 0,
        message: `Movement break time, ${firstName}! 🧘 Stand up, stretch, and take a quick posture walk.`
      });
    }
  }

  return reminders;
};

/**
 * Scenario: Weekly wellness reports to dispatch
 */
const checkWeeklyReportsToDispatch = async () => {
  if (!isDBReady()) return [];

  const reports = await WeeklyReport.find().sort({ createdAt: -1 }).limit(50);
  const dispatches = [];

  for (const rep of reports) {
    const userId = rep.userId;
    if (!userId) continue;

    const [profile, pref] = await Promise.all([
      Profile.findOne({ userId }),
      NotificationPreference.findOne({ userId })
    ]);

    if (!pref?.whatsappOptIn || !pref?.weeklyReportReminder) continue;
    const phone = normalizePhoneE164(pref.whatsappNumber);
    if (!phone) continue;

    const dedupeKey = `weekly.report:${userId}:${rep.weekStartDate}`;
    if (await isAlreadySent(userId, dedupeKey)) continue;

    dispatches.push({
      eventType: 'weekly.report',
      userId: String(userId),
      dedupeKey,
      dateKey: rep.weekStartDate,
      name: profile?.fullName || 'Member',
      whatsappNumber: phone,
      consent: true,
      avgSteps: rep.avgDailySteps,
      message: `📊 NutritionHub Weekly Report:\nAvg Steps: ${rep.avgDailySteps.toLocaleString()}/day\nHydration Consistency: ${rep.waterConsistencyRate}%\nAI Insight: ${rep.aiSummary}`
    });
  }

  return dispatches;
};

/**
 * Scenario: Goal achievement celebration
 */
const checkGoalAchievements = async () => {
  if (!isDBReady()) return [];

  const prefs = await NotificationPreference.find({
    whatsappOptIn: true,
    achievementAlerts: true
  });

  const alerts = [];

  for (const pref of prefs) {
    const userId = pref.userId;
    if (!userId) continue;

    const phone = normalizePhoneE164(pref.whatsappNumber);
    if (!phone) continue;

    const [profile, goal] = await Promise.all([
      Profile.findOne({ userId }),
      Goal.findOne({ userId })
    ]);

    const timezone = profile?.timezone || pref.timezone || 'UTC';
    const localDate = getUserLocalDate(timezone);
    const dedupeKey = `fitness.milestone_achieved:${userId}:daily_steps_goal:${localDate}`;
    if (await isAlreadySent(userId, dedupeKey)) continue;

    const act = await DailyActivity.findOne({ userId, date: localDate });
    if (act && goal && act.steps >= goal.dailySteps) {
      const firstName = profile?.fullName ? profile.fullName.split(' ')[0] : 'there';
      alerts.push({
        eventType: 'fitness.milestone_achieved',
        milestoneId: 'daily_steps_goal',
        userId: String(userId),
        dedupeKey,
        dateKey: localDate,
        name: profile?.fullName || 'Member',
        whatsappNumber: phone,
        consent: true,
        steps: act.steps,
        goal: goal.dailySteps,
        message: `🎉 Goal Crushed, ${firstName}! You reached ${act.steps.toLocaleString()} steps today on NutritionHub, hitting 100% of your daily goal!`
      });
    }
  }

  return alerts;
};

module.exports = {
  checkUnloggedCalorieReminders,
  checkActivityReminders,
  checkHydrationReminders,
  checkInactivityReminders,
  checkWeeklyReportsToDispatch,
  checkGoalAchievements,
  matchesScheduledWindow
};
