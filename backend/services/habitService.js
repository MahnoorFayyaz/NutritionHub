/**
 * Habit Provisioning, Consecutive-Day Streak Calculation & Analytics Service
 */

const Habit = require('../models/Habit');
const HabitLog = require('../models/HabitLog');
const { getPredefinedHabits } = require('../data/predefinedHabits');
const n8nWebhookService = require('./n8nWebhookService');

/**
 * Date string arithmetic in pure YYYY-MM-DD calendar space (avoids DST shifts).
 */
const shiftDateKey = (dateKey, deltaDays) => {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().split('T')[0];
};

/**
 * Compute consecutive current streak & longest historical streak from sorted/set YYYY-MM-DD dates.
 */
const computeStreaksFromDates = (completedDateSet, todayStr) => {
  if (!completedDateSet || completedDateSet.size === 0) {
    return { currentStreak: 0, longestStreak: 0 };
  }

  // Current streak: start from today if completed today, else yesterday if completed yesterday
  let currentStreak = 0;
  let cursor = completedDateSet.has(todayStr) ? todayStr : shiftDateKey(todayStr, -1);
  while (completedDateSet.has(cursor)) {
    currentStreak += 1;
    cursor = shiftDateKey(cursor, -1);
  }

  // Longest streak across all completion dates
  const sorted = Array.from(completedDateSet).sort();
  let longestStreak = 0;
  let run = 0;
  let prev = null;

  for (const dStr of sorted) {
    if (prev && shiftDateKey(prev, 1) === dStr) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longestStreak) longestStreak = run;
    prev = dStr;
  }

  return { currentStreak, longestStreak };
};

/**
 * Idempotently provisions all 9 predefined healthy habits for a user.
 * Never duplicates existing habitKey entries or deletes custom user habits.
 */
const ensurePredefinedHabitsForUser = async (userId, goals = {}) => {
  const existing = await Habit.find({ userId });
  const existingKeys = new Set(existing.map(h => h.habitKey).filter(Boolean));
  const existingNames = new Set(existing.map(h => h.name.toLowerCase()));

  const predefined = getPredefinedHabits(goals);
  const toInsert = [];

  for (const item of predefined) {
    if (existingKeys.has(item.habitKey)) continue;
    // If an older account already has a matching name, attach habitKey safely instead of duplicating
    const matchByName = existing.find(h => h.name.toLowerCase() === item.name.toLowerCase());
    if (matchByName) {
      matchByName.habitKey = item.habitKey;
      matchByName.isPredefined = true;
      if (matchByName.targetValue === null) {
        matchByName.targetValue = item.targetValue;
        matchByName.targetUnit = item.targetUnit;
      }
      await matchByName.save();
      existingKeys.add(item.habitKey);
      continue;
    }
    if (!existingNames.has(item.name.toLowerCase())) {
      toInsert.push({
        userId,
        habitKey: item.habitKey,
        name: item.name,
        category: item.category,
        description: item.description,
        icon: item.icon,
        isPredefined: true,
        enabled: true,
        targetValue: item.targetValue,
        targetUnit: item.targetUnit,
        streak: 0,
        longestStreak: 0
      });
    }
  }

  if (toInsert.length > 0) {
    await Habit.insertMany(toInsert);
  }
};

/**
 * Recalculates and persists accurate streaks for a single habit from HabitLog history.
 */
const recalculateHabitStreak = async (habit, userId, timezone = 'UTC') => {
  const todayStr = n8nWebhookService.getUserLocalDate(timezone);
  const logs = await HabitLog.find({ habitId: habit._id, userId, completed: true }).sort({ date: 1 });
  const dateSet = new Set(logs.map(l => l.date));
  const { currentStreak, longestStreak } = computeStreaksFromDates(dateSet, todayStr);

  habit.streak = currentStreak;
  habit.longestStreak = Math.max(habit.longestStreak || 0, longestStreak);
  await habit.save();
  return { currentStreak, longestStreak: habit.longestStreak, dateSet };
};

/**
 * Returns all user habits enriched with completion status, timestamps, streaks,
 * and 7-day / 30-day completion percentages.
 */
const getUserHabitsWithStats = async (userId, timezone = 'UTC', goals = {}) => {
  await ensurePredefinedHabitsForUser(userId, goals);

  const todayStr = n8nWebhookService.getUserLocalDate(timezone);
  const weekStartStr = shiftDateKey(todayStr, -6);
  const monthStartStr = shiftDateKey(todayStr, -29);

  const [habits, allLogs] = await Promise.all([
    Habit.find({ userId }).sort({ isPredefined: -1, createdAt: 1 }),
    HabitLog.find({ userId, completed: true }).sort({ date: 1 })
  ]);

  const logsByHabit = new Map();
  for (const log of allLogs) {
    const key = String(log.habitId);
    if (!logsByHabit.has(key)) logsByHabit.set(key, []);
    logsByHabit.get(key).push(log);
  }

  const enriched = [];
  for (const h of habits) {
    const hLogs = logsByHabit.get(String(h._id)) || [];
    const dateSet = new Set(hLogs.map(l => l.date));
    const todayLog = hLogs.find(l => l.date === todayStr);

    const { currentStreak, longestStreak } = computeStreaksFromDates(dateSet, todayStr);
    const persistedLongest = Math.max(h.longestStreak || 0, longestStreak);

    if (h.streak !== currentStreak || (h.longestStreak || 0) !== persistedLongest) {
      h.streak = currentStreak;
      h.longestStreak = persistedLongest;
      await h.save();
    }

    let weeklyCompleted = 0;
    let monthlyCompleted = 0;
    for (const dStr of dateSet) {
      if (dStr >= weekStartStr && dStr <= todayStr) weeklyCompleted += 1;
      if (dStr >= monthStartStr && dStr <= todayStr) monthlyCompleted += 1;
    }

    const latestLog = hLogs.length > 0 ? hLogs[hLogs.length - 1] : null;

    enriched.push({
      ...h.toObject(),
      enabled: h.enabled !== false,
      streak: currentStreak,
      longestStreak: persistedLongest,
      completedToday: Boolean(todayLog),
      completedAtToday: todayLog?.loggedAt || null,
      lastCompletedAt: latestLog?.loggedAt || null,
      weeklyCompleted,
      weeklyRate: Math.round((weeklyCompleted / 7) * 100),
      monthlyCompleted,
      monthlyRate: Math.round((monthlyCompleted / 30) * 100)
    });
  }

  return enriched;
};

module.exports = {
  shiftDateKey,
  computeStreaksFromDates,
  ensurePredefinedHabitsForUser,
  recalculateHabitStreak,
  getUserHabitsWithStats
};
