const express = require('express');
const router = express.Router();
const { authMiddleware } = require('../middleware/auth');
const { isDBReady } = require('../config/db');
const n8nWebhookService = require('../services/n8nWebhookService');
const habitService = require('../services/habitService');

const Profile = require('../models/Profile');
const Goal = require('../models/Goal');
const DailyActivity = require('../models/DailyActivity');
const Meal = require('../models/Meal');
const WaterLog = require('../models/WaterLog');
const ExerciseLog = require('../models/ExerciseLog');
const HabitLog = require('../models/HabitLog');
const aiService = require('../services/aiService');

/**
 * Enhanced Analytics & Reports Endpoint
 * Supports ?period=weekly (7 days) or ?period=monthly (30 days)
 * Computes all calorie, macronutrient, activity, habit, and goal analytics strictly from MongoDB.
 */
router.get('/weekly', authMiddleware, async (req, res) => {
  if (!isDBReady()) return res.status(503).json({ success: false, message: 'Database unavailable.' });

  try {
    const userId = req.user.id;
    const period = req.query.period === 'monthly' ? 'monthly' : 'weekly';
    const numDays = period === 'monthly' ? 30 : 7;

    const [profile, goalsDoc] = await Promise.all([
      Profile.findOne({ userId }),
      Goal.findOne({ userId })
    ]);

    const goals = goalsDoc || { dailySteps: 9000, dailyCalories: 1900, dailyWaterMl: 2000, sleepHours: 8.0 };
    const timezone = profile?.timezone || 'UTC';
    const todayStr = n8nWebhookService.getUserLocalDate(timezone);
    const startStr = habitService.shiftDateKey(todayStr, -(numDays - 1));

    // Fetch all user records in period in parallel
    const [meals, activities, waterLogs, exercises, habitStats, habitLogs] = await Promise.all([
      Meal.find({ userId, date: { $gte: startStr, $lte: todayStr } }),
      DailyActivity.find({ userId, date: { $gte: startStr, $lte: todayStr } }),
      WaterLog.find({ userId, date: { $gte: startStr, $lte: todayStr } }),
      ExerciseLog.find({ userId, date: { $gte: startStr, $lte: todayStr } }),
      habitService.getUserHabitsWithStats(userId, timezone, goals),
      HabitLog.find({ userId, date: { $gte: startStr, $lte: todayStr }, completed: true })
    ]);

    // Index daily series by YYYY-MM-DD
    const dayBuckets = new Map();
    const chartLabels = [];
    for (let i = numDays - 1; i >= 0; i--) {
      const dStr = habitService.shiftDateKey(todayStr, -i);
      const [y, m, d] = dStr.split('-').map(Number);
      const label = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC'
      });
      chartLabels.push(label);
      dayBuckets.set(dStr, {
        date: dStr,
        label,
        calories: 0,
        proteinG: 0,
        carbsG: 0,
        fatG: 0,
        steps: 0,
        activeMinutes: 0,
        waterMl: 0,
        mealsCount: 0
      });
    }

    for (const m of meals) {
      const b = dayBuckets.get(m.date);
      if (b) {
        b.calories += Number(m.calories) || 0;
        b.proteinG += Number(m.proteinG) || 0;
        b.carbsG += Number(m.carbsG) || 0;
        b.fatG += Number(m.fatG) || 0;
        b.mealsCount += 1;
      }
    }

    for (const a of activities) {
      const b = dayBuckets.get(a.date);
      if (b) {
        b.steps += Number(a.steps) || 0;
        b.activeMinutes += Number(a.activeMinutes) || 0;
      }
    }

    for (const w of waterLogs) {
      const b = dayBuckets.get(w.date);
      if (b) {
        b.waterMl += Number(w.amountMl) || 0;
      }
    }

    const dailySeries = Array.from(dayBuckets.values());
    const calTarget = Number(goals.dailyCalories) || 1900;
    const stepTarget = Number(goals.dailySteps) || 9000;
    const waterTarget = Number(goals.dailyWaterMl) || 2000;

    // 1. Calorie Analytics
    const totalCalories = dailySeries.reduce((s, d) => s + d.calories, 0);
    const calorieDaysLogged = dailySeries.filter(d => d.mealsCount > 0).length;
    const avgDailyCalories = calorieDaysLogged > 0 ? Math.round(totalCalories / calorieDaysLogged) : 0;
    const calorieTargetPct = calorieDaysLogged > 0 ? Math.round((avgDailyCalories / calTarget) * 100) : 0;
    const adherenceDays = dailySeries.filter(d =>
      d.mealsCount > 0 && d.calories >= calTarget * 0.8 && d.calories <= calTarget * 1.15
    ).length;
    const calorieAdherencePct = calorieDaysLogged > 0 ? Math.round((adherenceDays / calorieDaysLogged) * 100) : 0;

    // 2. Macronutrient Analytics
    const round1 = (n) => Math.round(n * 10) / 10;
    const totalProteinG = round1(dailySeries.reduce((s, d) => s + d.proteinG, 0));
    const totalCarbsG = round1(dailySeries.reduce((s, d) => s + d.carbsG, 0));
    const totalFatG = round1(dailySeries.reduce((s, d) => s + d.fatG, 0));
    const divisor = Math.max(1, calorieDaysLogged);
    const avgProteinG = round1(totalProteinG / divisor);
    const avgCarbsG = round1(totalCarbsG / divisor);
    const avgFatG = round1(totalFatG / divisor);

    const pKcal = totalProteinG * 4;
    const cKcal = totalCarbsG * 4;
    const fKcal = totalFatG * 9;
    const macroKcalSum = pKcal + cKcal + fKcal;

    const macroDistributionPct = macroKcalSum > 0 ? {
      protein: Math.round((pKcal / macroKcalSum) * 100),
      carbs: Math.round((cKcal / macroKcalSum) * 100),
      fat: Math.max(0, 100 - Math.round((pKcal / macroKcalSum) * 100) - Math.round((cKcal / macroKcalSum) * 100))
    } : { protein: 0, carbs: 0, fat: 0 };

    // Personalized target grams (25% protein / 45% carbs / 30% fat of calTarget)
    const macroTargetsG = {
      protein: Math.round((calTarget * 0.25) / 4),
      carbs: Math.round((calTarget * 0.45) / 4),
      fat: Math.round((calTarget * 0.30) / 9)
    };

    // 3. Activity Analytics
    const totalSteps = dailySeries.reduce((s, d) => s + d.steps, 0);
    const avgDailySteps = Math.round(totalSteps / numDays);
    const stepGoalRate = stepTarget > 0 ? Math.round((avgDailySteps / stepTarget) * 100) : 0;
    const daysGoalMet = dailySeries.filter(d => d.steps >= stepTarget).length;
    const totalExerciseMinutes = exercises.reduce((s, e) => s + (Number(e.durationMinutes) || 0), 0);
    const activityActiveMinutes = dailySeries.reduce((s, d) => s + d.activeMinutes, 0);

    // 4. Hydration Analytics
    const waterDaysLogged = dailySeries.filter(d => d.waterMl > 0).length;
    const waterConsistencyRate = Math.round((waterDaysLogged / numDays) * 100);
    const avgDailyWaterMl = Math.round(dailySeries.reduce((s, d) => s + d.waterMl, 0) / numDays);

    // 5. Habit Analytics (scoped strictly to enabled habits and selected period)
    const enabledHabits = habitStats.filter(h => h.enabled !== false);
    const periodLogCounts = new Map();
    for (const hl of habitLogs) {
      const k = String(hl.habitId);
      periodLogCounts.set(k, (periodLogCounts.get(k) || 0) + 1);
    }

    const perHabitPerformance = enabledHabits.map(h => {
      const completedDays = Math.min(numDays, periodLogCounts.get(String(h._id)) || 0);
      return {
        _id: h._id,
        name: h.name,
        category: h.category,
        completedDays,
        totalDays: numDays,
        rate: Math.round((completedDays / numDays) * 100),
        streak: h.streak,
        longestStreak: h.longestStreak
      };
    });

    const possibleHabitChecks = enabledHabits.length * numDays;
    const actualHabitChecks = perHabitPerformance.reduce((s, h) => s + h.completedDays, 0);
    const habitCompletionRate = possibleHabitChecks > 0
      ? Math.round((actualHabitChecks / possibleHabitChecks) * 100)
      : 0;

    // 6. Weight & Goal Progress
    let bmi = null;
    if (profile?.heightCm > 0 && profile?.weightKg > 0) {
      const hM = profile.heightCm / 100;
      bmi = Math.round((profile.weightKg / (hM * hM)) * 10) / 10;
    }

    const hasData = meals.length > 0 || activities.length > 0 || waterLogs.length > 0 || exercises.length > 0 || habitLogs.length > 0;

    const aiSummary = await aiService.generateWeeklyReportReview(
      profile?.fullName || 'Member',
      avgDailySteps,
      stepGoalRate,
      calorieDaysLogged,
      waterConsistencyRate,
      habitCompletionRate
    );

    res.json({
      success: true,
      period,
      numDays,
      hasData,
      weekRange: { start: startStr, end: todayStr },
      metrics: {
        avgDailySteps,
        stepGoalRate,
        daysGoalMet,
        totalSteps,
        totalExerciseMinutes: Math.max(totalExerciseMinutes, activityActiveMinutes),
        exerciseSessions: exercises.length,
        calorieDaysLogged,
        totalCalories,
        avgDailyCalories,
        calorieTarget: calTarget,
        calorieTargetPct,
        calorieAdherencePct,
        waterConsistencyRate,
        avgDailyWaterMl,
        waterTargetMl: waterTarget,
        habitCompletionRate,
        longestStreakOverall: Math.max(0, ...enabledHabits.map(h => h.longestStreak || 0))
      },
      macros: {
        totalProteinG,
        totalCarbsG,
        totalFatG,
        avgProteinG,
        avgCarbsG,
        avgFatG,
        distributionPct: macroDistributionPct,
        targetsG: macroTargetsG
      },
      goalProgress: {
        weightKg: profile?.weightKg || null,
        heightCm: profile?.heightCm || null,
        bmi,
        calorieAdherencePct,
        stepGoalRate: Math.min(100, stepGoalRate),
        waterConsistencyRate,
        habitCompletionRate
      },
      chartData: {
        labels: chartLabels,
        calories: dailySeries.map(d => d.calories),
        calorieTarget: calTarget,
        steps: dailySeries.map(d => d.steps),
        stepTarget,
        activeMinutes: dailySeries.map(d => d.activeMinutes),
        waterMl: dailySeries.map(d => d.waterMl)
      },
      habits: perHabitPerformance,
      aiSummary
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Unable to load analytics report.' });
  }
});

module.exports = router;
