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
const NotificationPreference = require('../models/NotificationPreference');
const aiService = require('../services/aiService');

router.get('/', authMiddleware, async (req, res) => {
  if (!isDBReady()) return res.status(503).json({ success: false, message: 'Database unavailable.' });

  try {
    const userId = req.user.id;
    const profile = await Profile.findOne({ userId });
    const timezone = profile?.timezone || 'UTC';
    const todayStr = n8nWebhookService.getUserLocalDate(timezone);

    const [goalsDoc, notif, activityDoc, meals, waterLogs, exercises] = await Promise.all([
      Goal.findOne({ userId }),
      NotificationPreference.findOne({ userId }),
      DailyActivity.findOne({ userId, date: todayStr }),
      Meal.find({ userId, date: todayStr }).sort({ createdAt: 1 }),
      WaterLog.find({ userId, date: todayStr }),
      ExerciseLog.find({ userId, date: todayStr })
    ]);

    const goals = goalsDoc || { dailySteps: 9000, dailyCalories: 1900, dailyWaterMl: 2000, sleepHours: 8.0 };
    const activity = activityDoc || { steps: 0, distanceKm: 0, activeMinutes: 0, caloriesBurned: 0 };

    const enrichedHabits = await habitService.getUserHabitsWithStats(userId, timezone, goals);

    const totalCalories = meals.reduce((sum, m) => sum + (Number(m.calories) || 0), 0);
    const totalProtein = Math.round(meals.reduce((sum, m) => sum + (Number(m.proteinG) || 0), 0) * 10) / 10;
    const totalCarbs = Math.round(meals.reduce((sum, m) => sum + (Number(m.carbsG) || 0), 0) * 10) / 10;
    const totalFat = Math.round(meals.reduce((sum, m) => sum + (Number(m.fatG) || 0), 0) * 10) / 10;

    const totalWaterMl = waterLogs.reduce((sum, w) => sum + (Number(w.amountMl) || 0), 0);
    const waterGlasses = Math.floor(totalWaterMl / 250);

    const exerciseMinutes = exercises.reduce((sum, e) => sum + (Number(e.durationMinutes) || 0), 0);
    const exerciseCals = exercises.reduce((sum, e) => sum + (Number(e.caloriesBurned) || 0), 0);

    const chartLabels = [];
    const chartSteps = [];
    const chartCalories = [];
    const now = new Date();

    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const dStr = n8nWebhookService.getUserLocalDate(timezone, d);
      const dayName = d.toLocaleDateString('en-US', { weekday: 'short' });
      chartLabels.push(dayName);

      const [pastAct, pastMeals] = await Promise.all([
        DailyActivity.findOne({ userId, date: dStr }),
        Meal.find({ userId, date: dStr })
      ]);
      chartSteps.push(pastAct ? pastAct.steps : 0);
      chartCalories.push(pastMeals.reduce((sum, m) => sum + (Number(m.calories) || 0), 0));
    }

    const recentMealsDesc = meals.map(m => m.mealName).join(', ') || 'No meals logged yet';
    const aiInsight = await aiService.generateDailyInsight(
      profile?.fullName || 'Member',
      activity.steps,
      goals.dailySteps,
      totalCalories,
      goals.dailyCalories,
      waterGlasses,
      Math.max(1, Math.floor((goals.dailyWaterMl || 2000) / 250)),
      recentMealsDesc
    );

    res.json({
      success: true,
      profile,
      goals,
      notif,
      activity,
      meals,
      nutrition: {
        calories: totalCalories,
        protein: totalProtein,
        carbs: totalCarbs,
        fat: totalFat
      },
      water: {
        totalMl: totalWaterMl,
        glasses: waterGlasses
      },
      exercise: {
        minutes: exerciseMinutes,
        calories: exerciseCals,
        logs: exercises
      },
      habits: enrichedHabits,
      percentages: {
        steps: Math.min(100, Math.round((activity.steps / (goals.dailySteps || 9000)) * 100)),
        calories: Math.min(100, Math.round((totalCalories / (goals.dailyCalories || 1900)) * 100)),
        water: Math.min(100, Math.round((totalWaterMl / (goals.dailyWaterMl || 2000)) * 100))
      },
      chartData: {
        labels: chartLabels,
        steps: chartSteps,
        calories: chartCalories
      },
      aiInsight
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Unable to load dashboard data.' });
  }
});

module.exports = router;
