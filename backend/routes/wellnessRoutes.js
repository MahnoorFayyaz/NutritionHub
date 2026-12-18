const express = require('express');
const router = express.Router();
const { authMiddleware, OBJECT_ID_REGEX } = require('../middleware/auth');
const { isDBReady } = require('../config/db');
const { sanitizeText, parseBoundedNumber } = require('../middleware/security');
const n8nWebhookService = require('../services/n8nWebhookService');
const habitService = require('../services/habitService');

const Meal = require('../models/Meal');
const HealthyMeal = require('../models/HealthyMeal');
const WaterLog = require('../models/WaterLog');
const ExerciseLog = require('../models/ExerciseLog');
const Habit = require('../models/Habit');
const HabitLog = require('../models/HabitLog');
const DailyActivity = require('../models/DailyActivity');
const Profile = require('../models/Profile');
const Goal = require('../models/Goal');

const ALLOWED_MEAL_TIMES = new Set(['Breakfast', 'Lunch', 'Dinner', 'Snack', 'Snacks']);
const ALLOWED_INTENSITIES = new Set(['Light', 'Moderate', 'High']);

const getProfileAndDate = async (userId) => {
  const profile = await Profile.findOne({ userId });
  const timezone = profile?.timezone || 'UTC';
  return {
    profile,
    timezone,
    todayStr: n8nWebhookService.getUserLocalDate(timezone)
  };
};

// Add Meal (Supports Option A: Built-in HealthyMeal with serving scaling, and Option B: Custom manual meal)
router.post('/meals', authMiddleware, async (req, res) => {
  if (!isDBReady()) return res.status(503).json({ success: false, message: 'Database unavailable.' });

  try {
    const { todayStr } = await getProfileAndDate(req.user.id);
    const healthyMealId = req.body.healthyMealId;

    // OPTION A: Built-in HealthyMeal Selection
    if (healthyMealId) {
      if (!OBJECT_ID_REGEX.test(String(healthyMealId))) {
        return res.status(400).json({ success: false, message: 'Invalid healthy meal ID.' });
      }
      const catalogMeal = await HealthyMeal.findById(healthyMealId);
      if (!catalogMeal) {
        return res.status(404).json({ success: false, message: 'Selected healthy meal was not found.' });
      }

      const servingMultiplier = parseBoundedNumber(req.body.servingMultiplier, { min: 0.25, max: 10, fallback: 1 });
      if (servingMultiplier === null) {
        return res.status(400).json({ success: false, message: 'Serving size multiplier must be between 0.25 and 10.' });
      }

      const defaultSlot = catalogMeal.category === 'Snacks' ? 'Snack' : catalogMeal.category;
      const mealTime = ALLOWED_MEAL_TIMES.has(req.body.mealTime) ? req.body.mealTime : defaultSlot;
      const normalizedSlot = mealTime === 'Snacks' ? 'Snack' : mealTime;

      const round1 = (n) => Math.round(n * 10) / 10;
      const scaledCalories = Math.round(catalogMeal.calories * servingMultiplier);
      const scaledProtein = round1(catalogMeal.proteinG * servingMultiplier);
      const scaledCarbs = round1(catalogMeal.carbsG * servingMultiplier);
      const scaledFat = round1(catalogMeal.fatG * servingMultiplier);
      const servingLabel = servingMultiplier === 1
        ? catalogMeal.servingSize
        : `${servingMultiplier}x (${catalogMeal.servingSize})`;

      const recentWindow = new Date(Date.now() - 10 * 1000);
      const duplicate = await Meal.findOne({
        userId: req.user.id,
        date: todayStr,
        mealTime: normalizedSlot,
        mealName: catalogMeal.name,
        calories: scaledCalories,
        createdAt: { $gte: recentWindow }
      });
      if (duplicate) {
        return res.status(409).json({
          success: false,
          duplicate: true,
          message: 'This meal entry was just logged. Duplicate submission prevented.'
        });
      }

      const meal = await Meal.create({
        userId: req.user.id,
        date: todayStr,
        mealTime: normalizedSlot,
        mealName: catalogMeal.name,
        category: catalogMeal.category,
        description: catalogMeal.description,
        servingSize: servingLabel,
        servingMultiplier,
        sourceType: 'database',
        healthyMealId: catalogMeal._id,
        dietaryTags: catalogMeal.dietaryTags || [],
        isEstimated: true,
        calories: scaledCalories,
        proteinG: scaledProtein,
        carbsG: scaledCarbs,
        fatG: scaledFat
      });

      n8nWebhookService.dispatchAsync(() => n8nWebhookService.evaluateCalorieLimitExceeded(req.user.id));
      return res.status(201).json({ success: true, meal });
    }

    // OPTION B: Manual Custom Meal Logging
    const rawTime = ALLOWED_MEAL_TIMES.has(req.body.mealTime) ? req.body.mealTime : 'Lunch';
    const mealTime = rawTime === 'Snacks' ? 'Snack' : rawTime;
    const mealName = sanitizeText(req.body.mealName, 140);
    const category = sanitizeText(req.body.category, 60) || 'Custom';
    const description = sanitizeText(req.body.description, 300);
    const servingSize = sanitizeText(req.body.servingSize, 80) || '1 serving';

    const calories = parseBoundedNumber(req.body.calories, { min: 0, max: 10000, fallback: null });
    const proteinG = parseBoundedNumber(req.body.proteinG, { min: 0, max: 1000, fallback: 0 });
    const carbsG = parseBoundedNumber(req.body.carbsG, { min: 0, max: 1000, fallback: 0 });
    const fatG = parseBoundedNumber(req.body.fatG, { min: 0, max: 1000, fallback: 0 });

    if (!mealName || calories === null || proteinG === null || carbsG === null || fatG === null) {
      return res.status(400).json({ success: false, message: 'Valid meal name and calorie/macro amounts are required.' });
    }

    const recentWindow = new Date(Date.now() - 10 * 1000);
    const duplicate = await Meal.findOne({
      userId: req.user.id,
      date: todayStr,
      mealTime,
      mealName,
      calories,
      createdAt: { $gte: recentWindow }
    });
    if (duplicate) {
      return res.status(409).json({
        success: false,
        duplicate: true,
        message: 'This custom meal entry was just logged. Duplicate submission prevented.'
      });
    }

    const meal = await Meal.create({
      userId: req.user.id,
      date: todayStr,
      mealTime,
      mealName,
      category,
      description,
      servingSize,
      servingMultiplier: 1,
      sourceType: 'custom',
      healthyMealId: null,
      isEstimated: true,
      calories,
      proteinG,
      carbsG,
      fatG
    });

    n8nWebhookService.dispatchAsync(() => n8nWebhookService.evaluateCalorieLimitExceeded(req.user.id));
    res.status(201).json({ success: true, meal });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to log meal.' });
  }
});

// Delete Meal
router.delete('/meals/:id', authMiddleware, async (req, res) => {
  if (!isDBReady()) return res.status(503).json({ success: false, message: 'Database unavailable.' });
  if (!OBJECT_ID_REGEX.test(req.params.id)) {
    return res.status(400).json({ success: false, message: 'Invalid meal ID.' });
  }

  try {
    const deleted = await Meal.findOneAndDelete({ _id: req.params.id, userId: req.user.id });
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Meal not found.' });
    }
    res.json({ success: true, message: 'Meal deleted' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to delete meal.' });
  }
});

// Quick Add Water (+250ml)
router.post('/water', authMiddleware, async (req, res) => {
  if (!isDBReady()) return res.status(503).json({ success: false, message: 'Database unavailable.' });

  try {
    const amountMl = parseBoundedNumber(req.body.amountMl, { min: 50, max: 5000, fallback: 250 });
    if (amountMl === null) {
      return res.status(400).json({ success: false, message: 'Water amount must be between 50ml and 5000ml.' });
    }

    const { todayStr } = await getProfileAndDate(req.user.id);

    await WaterLog.create({
      userId: req.user.id,
      date: todayStr,
      amountMl
    });

    const logs = await WaterLog.find({ userId: req.user.id, date: todayStr });
    const totalMl = logs.reduce((sum, w) => sum + w.amountMl, 0);

    res.json({ success: true, totalMl, glasses: Math.floor(totalMl / 250) });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to log water intake.' });
  }
});

// Add Exercise
router.post('/exercise', authMiddleware, async (req, res) => {
  if (!isDBReady()) return res.status(503).json({ success: false, message: 'Database unavailable.' });

  try {
    const activityName = sanitizeText(req.body.activityName, 120);
    const durationMinutes = parseBoundedNumber(req.body.durationMinutes, { min: 1, max: 1440, fallback: null });
    const caloriesBurned = parseBoundedNumber(req.body.caloriesBurned, { min: 0, max: 10000, fallback: 0 });
    const intensity = ALLOWED_INTENSITIES.has(req.body.intensity) ? req.body.intensity : 'Moderate';
    const notes = sanitizeText(req.body.notes, 300);

    if (!activityName || durationMinutes === null || caloriesBurned === null) {
      return res.status(400).json({ success: false, message: 'Valid activity name and duration (1-1440 min) are required.' });
    }

    const { todayStr } = await getProfileAndDate(req.user.id);

    const exercise = await ExerciseLog.create({
      userId: req.user.id,
      date: todayStr,
      activityName,
      durationMinutes,
      caloriesBurned,
      intensity,
      notes
    });

    const act = await DailyActivity.findOne({ userId: req.user.id, date: todayStr });
    if (act) {
      act.activeMinutes += durationMinutes;
      act.caloriesBurned += caloriesBurned;
      await act.save();
    } else {
      await DailyActivity.create({
        userId: req.user.id,
        date: todayStr,
        steps: 0,
        activeMinutes: durationMinutes,
        caloriesBurned,
        source: 'Manual Log'
      });
    }

    n8nWebhookService.dispatchAsync(() => n8nWebhookService.evaluateFitnessMilestones(req.user.id));
    res.status(201).json({ success: true, exercise });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to log exercise.' });
  }
});

// Get Habits with predefined catalog, streaks & weekly/monthly completion rates
router.get('/habits', authMiddleware, async (req, res) => {
  if (!isDBReady()) return res.status(503).json({ success: false, message: 'Database unavailable.' });

  try {
    const [{ timezone }, goals] = await Promise.all([
      getProfileAndDate(req.user.id),
      Goal.findOne({ userId: req.user.id })
    ]);
    const habits = await habitService.getUserHabitsWithStats(req.user.id, timezone, goals || {});
    res.json({ success: true, habits });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Unable to load habits.' });
  }
});

// Add Custom Habit
router.post('/habits', authMiddleware, async (req, res) => {
  if (!isDBReady()) return res.status(503).json({ success: false, message: 'Database unavailable.' });

  try {
    const name = sanitizeText(req.body.name, 120);
    const category = sanitizeText(req.body.category, 60) || 'Wellness';
    const description = sanitizeText(req.body.description, 240);
    const targetValue = parseBoundedNumber(req.body.targetValue, { min: 1, max: 100000, fallback: null });
    const targetUnit = sanitizeText(req.body.targetUnit, 30);

    if (!name) {
      return res.status(400).json({ success: false, message: 'Habit name is required.' });
    }

    const existing = await Habit.findOne({
      userId: req.user.id,
      name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i')
    });
    if (existing) {
      return res.status(409).json({ success: false, message: 'A habit with this name already exists.' });
    }

    const habit = await Habit.create({
      userId: req.user.id,
      name,
      category,
      description,
      isPredefined: false,
      enabled: true,
      targetValue,
      targetUnit,
      streak: 0,
      longestStreak: 0
    });

    res.status(201).json({ success: true, habit });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to create habit.' });
  }
});

// Customize Habit (enable/disable, adjust targetValue/targetUnit)
router.patch('/habits/:id', authMiddleware, async (req, res) => {
  if (!isDBReady()) return res.status(503).json({ success: false, message: 'Database unavailable.' });
  if (!OBJECT_ID_REGEX.test(req.params.id)) {
    return res.status(400).json({ success: false, message: 'Invalid habit ID.' });
  }

  try {
    const habit = await Habit.findOne({ _id: req.params.id, userId: req.user.id });
    if (!habit) {
      return res.status(404).json({ success: false, message: 'Habit not found.' });
    }

    if (req.body.enabled !== undefined) habit.enabled = Boolean(req.body.enabled);
    if (req.body.targetValue !== undefined) {
      const tv = parseBoundedNumber(req.body.targetValue, { min: 1, max: 100000, fallback: null });
      if (tv === null && req.body.targetValue !== null) {
        return res.status(400).json({ success: false, message: 'Invalid habit target value.' });
      }
      habit.targetValue = tv;
    }
    if (req.body.targetUnit !== undefined) habit.targetUnit = sanitizeText(req.body.targetUnit, 30);
    if (!habit.isPredefined && req.body.name) habit.name = sanitizeText(req.body.name, 120);

    await habit.save();
    res.json({ success: true, habit });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to update habit settings.' });
  }
});

// Toggle or Set Habit Completion for Today (prevents duplicate logs & calculates true consecutive streaks)
router.post('/habits/:id/toggle', authMiddleware, async (req, res) => {
  if (!isDBReady()) return res.status(503).json({ success: false, message: 'Database unavailable.' });
  if (!OBJECT_ID_REGEX.test(req.params.id)) {
    return res.status(400).json({ success: false, message: 'Invalid habit ID.' });
  }

  try {
    const habitId = req.params.id;
    const { timezone, todayStr } = await getProfileAndDate(req.user.id);

    const habit = await Habit.findOne({ _id: habitId, userId: req.user.id });
    if (!habit) {
      return res.status(404).json({ success: false, message: 'Habit not found.' });
    }

    const existingLog = await HabitLog.findOne({ habitId, userId: req.user.id, date: todayStr });
    const desiredCompleted = typeof req.body?.completed === 'boolean'
      ? req.body.completed
      : !(existingLog && existingLog.completed);

    let loggedAt = existingLog?.loggedAt || null;

    if (desiredCompleted) {
      const updatedLog = await HabitLog.findOneAndUpdate(
        { habitId, userId: req.user.id, date: todayStr },
        {
          $set: { completed: true },
          $setOnInsert: { loggedAt: new Date() }
        },
        { upsert: true, new: true }
      );
      loggedAt = updatedLog.loggedAt;
    } else if (existingLog) {
      await HabitLog.findOneAndDelete({ _id: existingLog._id });
      loggedAt = null;
    }

    const { currentStreak, longestStreak } = await habitService.recalculateHabitStreak(habit, req.user.id, timezone);

    if (desiredCompleted) {
      n8nWebhookService.dispatchAsync(() => n8nWebhookService.evaluateFitnessMilestones(req.user.id, { habit }));
    }

    res.json({
      success: true,
      completed: desiredCompleted,
      loggedAt,
      streak: currentStreak,
      longestStreak
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to update habit.' });
  }
});

module.exports = router;
