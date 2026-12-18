const express = require('express');
const router = express.Router();
const { authMiddleware } = require('../middleware/auth');
const { isDBReady } = require('../config/db');
const { sanitizeText, parseBoundedNumber } = require('../middleware/security');
const HealthyMeal = require('../models/HealthyMeal');
const mealCatalogService = require('../services/mealCatalogService');
const vectorSearchService = require('../services/vectorSearchService');

const ALLOWED_CATEGORIES = new Set(['All', 'Breakfast', 'Lunch', 'Dinner', 'Snacks']);

/**
 * Browse & filter built-in healthy meals (Option A catalog)
 */
router.get('/', authMiddleware, async (req, res) => {
  if (!isDBReady()) return res.status(503).json({ success: false, message: 'Database unavailable.' });

  try {
    await mealCatalogService.ensureSeededOnce();

    const category = ALLOWED_CATEGORIES.has(req.query.category) ? req.query.category : 'All';
    const dietary = sanitizeText(req.query.dietary || '', 60);
    const maxCalories = parseBoundedNumber(req.query.maxCalories, { min: 50, max: 5000, fallback: null });
    const minProtein = parseBoundedNumber(req.query.minProtein, { min: 0, max: 500, fallback: null });

    const filter = {};
    if (category !== 'All') filter.category = category;
    if (maxCalories !== null) filter.calories = { $lte: maxCalories };
    if (minProtein !== null) filter.proteinG = { $gte: minProtein };
    if (dietary && dietary !== 'All') {
      const regex = new RegExp(dietary.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ dietaryPreferences: regex }, { dietaryTags: regex }];
    }

    const meals = await HealthyMeal.find(filter).select('-embedding').sort({ category: 1, name: 1 });
    res.json({
      success: true,
      count: meals.length,
      meals
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Unable to load healthy meal database.' });
  }
});

/**
 * Semantic vector similarity search over built-in healthy meals (Module 3)
 * Supports natural-language queries combined with category, calorie, protein, fat & dietary filters.
 */
router.get('/search', authMiddleware, async (req, res) => {
  if (!isDBReady()) return res.status(503).json({ success: false, message: 'Database unavailable.' });

  try {
    await mealCatalogService.ensureSeededOnce();

    const q = sanitizeText(req.query.q || '', 300);
    const category = ALLOWED_CATEGORIES.has(req.query.category) ? req.query.category : 'All';
    const dietary = sanitizeText(req.query.dietary || '', 60);
    const maxCalories = parseBoundedNumber(req.query.maxCalories, { min: 50, max: 5000, fallback: null });
    const minProtein = parseBoundedNumber(req.query.minProtein, { min: 0, max: 500, fallback: null });
    const maxFat = parseBoundedNumber(req.query.maxFat, { min: 0, max: 500, fallback: null });
    const limit = parseBoundedNumber(req.query.limit, { min: 1, max: 40, fallback: 15 });

    const results = await vectorSearchService.searchMeals({
      query: q,
      category,
      maxCalories,
      minProtein,
      maxFat,
      dietary,
      limit
    });

    res.json({
      success: true,
      query: q,
      searchMode: q ? 'semantic_vector' : 'filtered_browse',
      count: results.length,
      meals: results
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Unable to execute semantic meal search.' });
  }
});

module.exports = router;
