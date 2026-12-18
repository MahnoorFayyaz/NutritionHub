const mongoose = require('./_mongoose');

const MealSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  date: {
    type: String, // YYYY-MM-DD
    required: true
  },
  mealTime: {
    type: String,
    enum: ['Breakfast', 'Lunch', 'Dinner', 'Snack', 'Snacks'],
    default: 'Lunch'
  },
  mealName: {
    type: String,
    required: true
  },
  category: {
    type: String,
    default: 'Balanced'
  },
  description: { type: String, default: '' },
  servingSize: { type: String, default: '1 serving' },
  servingMultiplier: { type: Number, default: 1 },
  sourceType: {
    type: String,
    enum: ['database', 'custom'],
    default: 'custom'
  },
  healthyMealId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'HealthyMeal',
    default: null
  },
  dietaryTags: { type: [String], default: [] },
  isEstimated: { type: Boolean, default: true },
  calories: { type: Number, required: true },
  proteinG: { type: Number, default: 0 },
  carbsG: { type: Number, default: 0 },
  fatG: { type: Number, default: 0 }
}, { timestamps: true });

MealSchema.index({ userId: 1, date: 1 });

module.exports = mongoose.model('Meal', MealSchema);
