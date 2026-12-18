const mongoose = require('./_mongoose');

const HealthyMealSchema = new mongoose.Schema({
  slug: { type: String, required: true, unique: true, trim: true },
  name: { type: String, required: true, trim: true },
  category: {
    type: String,
    enum: ['Breakfast', 'Lunch', 'Dinner', 'Snacks'],
    required: true
  },
  description: { type: String, default: '' },
  ingredients: { type: [String], default: [] },
  servingSize: { type: String, required: true },
  servingGrams: { type: Number, default: 200 },
  calories: { type: Number, required: true },
  proteinG: { type: Number, required: true },
  carbsG: { type: Number, required: true },
  fatG: { type: Number, required: true },
  fiberG: { type: Number, default: 0 },
  sugarG: { type: Number, default: 0 },
  dietaryTags: { type: [String], default: [] },
  dietaryPreferences: { type: [String], default: [] },
  isPakistani: { type: Boolean, default: false },
  imageUrl: { type: String, default: '' },
  isEstimated: { type: Boolean, default: true },
  embedding: { type: [Number], default: [] },
  embeddingModel: { type: String, default: '' }
}, { timestamps: true });

HealthyMealSchema.index({ category: 1, calories: 1, proteinG: 1 });

module.exports = mongoose.model('HealthyMeal', HealthyMealSchema);
