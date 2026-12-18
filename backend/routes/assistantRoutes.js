const express = require('express');
const router = express.Router();
const { authMiddleware } = require('../middleware/auth');
const { isDBReady } = require('../config/db');
const { createRateLimiter, sanitizeText } = require('../middleware/security');
const n8nWebhookService = require('../services/n8nWebhookService');

const Profile = require('../models/Profile');
const Goal = require('../models/Goal');
const DailyActivity = require('../models/DailyActivity');
const Meal = require('../models/Meal');
const WaterLog = require('../models/WaterLog');
const ExerciseLog = require('../models/ExerciseLog');
const Habit = require('../models/Habit');
const AIChatHistory = require('../models/AIChatHistory');
const aiService = require('../services/aiService');
const mealCatalogService = require('../services/mealCatalogService');
const ragService = require('../services/ragService');

const assistantLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 50,
  keyPrefix: 'assistant',
  message: 'Too many AI assistant requests. Please wait a moment.'
});

/**
 * Load authenticated user's persisted conversation history
 */
router.get('/history', authMiddleware, async (req, res) => {
  if (!isDBReady()) return res.status(503).json({ success: false, message: 'Database unavailable.' });

  try {
    const messages = await AIChatHistory.find({ userId: req.user.id })
      .sort({ createdAt: 1 })
      .limit(50)
      .select('role content retrievedSources safetyFlagged createdAt');
    res.json({ success: true, messages });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Unable to load chat history.' });
  }
});

/**
 * Clear current user's AI conversation history
 */
router.delete('/history', authMiddleware, async (req, res) => {
  if (!isDBReady()) return res.status(503).json({ success: false, message: 'Database unavailable.' });

  try {
    await AIChatHistory.deleteMany({ userId: req.user.id });
    res.json({ success: true, message: 'Chat history cleared.' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Unable to clear chat history.' });
  }
});

/**
 * Conversational RAG-powered AI NutriCoach endpoint
 */
router.post('/chat', authMiddleware, assistantLimiter, async (req, res) => {
  if (!isDBReady()) return res.status(503).json({ success: false, message: 'Database unavailable.' });

  try {
    const message = sanitizeText(req.body.message, 2000);
    if (!message) {
      return res.status(400).json({ success: false, message: 'Message is required.' });
    }

    await Promise.all([
      ragService.ensureIngestedOnce(),
      mealCatalogService.ensureSeededOnce()
    ]);

    const profile = await Profile.findOne({ userId: req.user.id });
    const timezone = profile?.timezone || 'UTC';
    const todayStr = n8nWebhookService.getUserLocalDate(timezone);

    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    const sevenDaysAgoStr = n8nWebhookService.getUserLocalDate(timezone, sevenDaysAgo);

    const [goalsDoc, activityDoc, mealsToday, recentMeals, waterLogs, exercisesToday, habits, priorHistory] = await Promise.all([
      Goal.findOne({ userId: req.user.id }),
      DailyActivity.findOne({ userId: req.user.id, date: todayStr }),
      Meal.find({ userId: req.user.id, date: todayStr }).sort({ createdAt: 1 }),
      Meal.find({ userId: req.user.id, date: { $gte: sevenDaysAgoStr } }).sort({ date: -1, createdAt: -1 }).limit(15),
      WaterLog.find({ userId: req.user.id, date: todayStr }),
      ExerciseLog.find({ userId: req.user.id, date: todayStr }),
      Habit.find({ userId: req.user.id, enabled: { $ne: false } }),
      AIChatHistory.find({ userId: req.user.id }).sort({ createdAt: -1 }).limit(6)
    ]);

    const goals = goalsDoc || { dailySteps: 9000, dailyCalories: 1900, dailyWaterMl: 2000, sleepHours: 8.0 };
    const activity = activityDoc || { steps: 0, activeMinutes: 0 };

    const totalCalories = mealsToday.reduce((sum, m) => sum + (Number(m.calories) || 0), 0);
    const proteinG = Math.round(mealsToday.reduce((sum, m) => sum + (Number(m.proteinG) || 0), 0) * 10) / 10;
    const carbsG = Math.round(mealsToday.reduce((sum, m) => sum + (Number(m.carbsG) || 0), 0) * 10) / 10;
    const fatG = Math.round(mealsToday.reduce((sum, m) => sum + (Number(m.fatG) || 0), 0) * 10) / 10;

    const waterMl = waterLogs.reduce((sum, w) => sum + (Number(w.amountMl) || 0), 0);
    const waterGlasses = Math.floor(waterMl / 250);
    const waterGoalGlasses = Math.max(1, Math.floor((goals.dailyWaterMl || 2000) / 250));

    let bmi = null;
    if (profile?.heightCm > 0 && profile?.weightKg > 0) {
      const hM = profile.heightCm / 100;
      bmi = Math.round((profile.weightKg / (hM * hM)) * 10) / 10;
    }

    const userContext = {
      userName: profile?.fullName || 'Member',
      age: profile?.age || null,
      gender: profile?.gender || null,
      heightCm: profile?.heightCm || null,
      weightKg: profile?.weightKg || null,
      bmi,
      activityLevel: profile?.activityLevel || null,
      dietaryPreferences: profile?.lifestylePreferences || null,
      steps: activity.steps || 0,
      stepGoal: goals.dailySteps || 9000,
      exerciseMinutesToday: exercisesToday.reduce((s, e) => s + (e.durationMinutes || 0), 0),
      calories: totalCalories,
      calGoal: goals.dailyCalories || 1900,
      remainingCalories: Math.max(0, (goals.dailyCalories || 1900) - totalCalories),
      proteinG,
      carbsG,
      fatG,
      waterMl,
      waterGlasses,
      waterGoalGlasses,
      mealsToday: mealsToday.map(m => `${m.mealTime}: ${m.mealName} (${m.calories} kcal)`),
      recentMealHistory: recentMeals.map(m => `${m.date} ${m.mealTime}: ${m.mealName} (${m.calories} kcal)`),
      habits: habits.map(h => ({ name: h.name, streak: h.streak }))
    };

    const orderedHistory = priorHistory.slice().reverse().map(h => ({
      role: h.role,
      content: h.content
    }));

    const aiResult = await aiService.chatWithAssistant(message, orderedHistory, userContext);

    // Save conversation turns isolated to authenticated user
    await AIChatHistory.insertMany([
      {
        userId: req.user.id,
        role: 'user',
        content: message
      },
      {
        userId: req.user.id,
        role: 'assistant',
        content: aiResult.reply,
        retrievedSources: aiResult.retrievedSources || [],
        safetyFlagged: Boolean(aiResult.safetyFlagged)
      }
    ]);

    res.json({
      success: true,
      reply: aiResult.reply,
      retrievedSources: aiResult.retrievedSources || [],
      safetyFlagged: Boolean(aiResult.safetyFlagged),
      mode: aiResult.mode
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Unable to generate assistant response.' });
  }
});

module.exports = router;
