/**
 * Vector Similarity Search Service
 * Performs cosine vector similarity search over MongoDB-persisted embeddings
 * for both HealthyMeal discovery (Module 3) and NutritionKnowledgeDocument RAG (Module 4).
 */

const HealthyMeal = require('../models/HealthyMeal');
const NutritionKnowledgeDocument = require('../models/NutritionKnowledgeDocument');
const { isDBReady } = require('../config/db');
const embeddingService = require('./embeddingService');

/**
 * Build a rich semantic text representation of a HealthyMeal for embedding.
 */
const buildMealEmbeddingText = (meal) => {
  const nutritionDescriptors = [];
  if (meal.calories <= 350) nutritionDescriptors.push('low-calorie light fewer calories weight loss');
  else if (meal.calories <= 500) nutritionDescriptors.push('moderate calories balanced weight management');
  if (meal.proteinG >= 22) nutritionDescriptors.push('high-protein rich in protein muscle recovery post-exercise');
  if (meal.fatG <= 10) nutritionDescriptors.push('low-fat lean light');
  if (meal.fiberG >= 6) nutritionDescriptors.push('high-fiber digestive gut health');
  if (meal.isPakistani) nutritionDescriptors.push('pakistani desi south asian home cooked');

  return [
    meal.name,
    meal.category,
    meal.description,
    `ingredients: ${(meal.ingredients || []).join(', ')}`,
    `serving: ${meal.servingSize}`,
    `nutrition: ${meal.calories} kcal, ${meal.proteinG}g protein, ${meal.carbsG}g carbs, ${meal.fatG}g fat`,
    `tags: ${(meal.dietaryTags || []).join(', ')}`,
    `preferences: ${(meal.dietaryPreferences || []).join(', ')}`,
    nutritionDescriptors.join(' ')
  ].join(' | ');
};

/**
 * Semantic Vector Search over HealthyMeal documents combined with structured nutritional filters.
 */
const searchMeals = async ({
  query = '',
  category = '',
  maxCalories = null,
  minProtein = null,
  maxFat = null,
  dietary = '',
  limit = 12
} = {}) => {
  if (!isDBReady()) return [];

  const filter = {};
  if (category && category !== 'All') {
    filter.category = category;
  }
  if (maxCalories !== null && Number.isFinite(Number(maxCalories))) {
    filter.calories = { $lte: Number(maxCalories) };
  }
  if (minProtein !== null && Number.isFinite(Number(minProtein))) {
    filter.proteinG = { $gte: Number(minProtein) };
  }
  if (maxFat !== null && Number.isFinite(Number(maxFat))) {
    filter.fatG = { $lte: Number(maxFat) };
  }
  if (dietary && dietary !== 'All') {
    const regex = new RegExp(dietary.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [
      { dietaryPreferences: regex },
      { dietaryTags: regex }
    ];
  }

  const candidates = await HealthyMeal.find(filter).lean();
  if (!candidates.length) return [];

  const trimmedQuery = String(query || '').trim();
  if (!trimmedQuery) {
    return candidates
      .slice(0, limit)
      .map(m => ({ ...m, similarityScore: null }));
  }

  // Generate embedding for the search query; align model with stored vectors if needed
  const sampleModel = candidates[0]?.embeddingModel || embeddingService.LOCAL_MODEL_ID;
  const forceLocal = sampleModel === embeddingService.LOCAL_MODEL_ID;
  const queryEmb = await embeddingService.generateEmbedding(trimmedQuery, {
    taskType: 'RETRIEVAL_QUERY',
    forceLocal
  });

  const ranked = candidates.map((meal) => {
    let docVec = meal.embedding;
    if (!Array.isArray(docVec) || docVec.length !== queryEmb.vector.length) {
      docVec = embeddingService.embedLocalSemantic(buildMealEmbeddingText(meal));
    }
    const similarityScore = Math.round(embeddingService.cosineSimilarity(queryEmb.vector, docVec) * 10000) / 10000;
    return {
      ...meal,
      embedding: undefined,
      similarityScore
    };
  });

  ranked.sort((a, b) => b.similarityScore - a.similarityScore);

  const minThreshold = Number(process.env.MEAL_SEARCH_MIN_SCORE) || 0.08;
  const filteredByRelevance = ranked.filter(r => r.similarityScore >= minThreshold);
  return filteredByRelevance.slice(0, limit);
};

/**
 * Semantic Vector Search over NutritionKnowledgeDocument chunks for RAG retrieval.
 */
const searchKnowledgeChunks = async ({
  query,
  category = '',
  topK = 4,
  minScore = 0.22
} = {}) => {
  if (!isDBReady() || !query || !String(query).trim()) return [];

  const filter = {};
  if (category) filter.category = category;

  const chunks = await NutritionKnowledgeDocument.find(filter).lean();
  if (!chunks.length) return [];

  const sampleModel = chunks[0]?.embeddingModel || embeddingService.LOCAL_MODEL_ID;
  const forceLocal = sampleModel === embeddingService.LOCAL_MODEL_ID;
  const queryEmb = await embeddingService.generateEmbedding(String(query).trim(), {
    taskType: 'RETRIEVAL_QUERY',
    forceLocal
  });

  const scored = chunks.map((chunk) => {
    let vec = chunk.embedding;
    if (!Array.isArray(vec) || vec.length !== queryEmb.vector.length) {
      vec = embeddingService.embedLocalSemantic(`${chunk.title} ${chunk.category} ${(chunk.tags || []).join(' ')} ${chunk.content}`);
    }
    const score = Math.round(embeddingService.cosineSimilarity(queryEmb.vector, vec) * 10000) / 10000;
    return {
      chunkId: chunk.chunkId,
      docId: chunk.docId,
      title: chunk.title,
      category: chunk.category,
      source: chunk.source,
      sourceUrl: chunk.sourceUrl,
      tags: chunk.tags,
      content: chunk.content,
      score
    };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.filter(c => c.score >= minScore).slice(0, topK);
};

module.exports = {
  buildMealEmbeddingText,
  searchMeals,
  searchKnowledgeChunks
};
