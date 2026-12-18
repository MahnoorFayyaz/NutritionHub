/**
 * Healthy Meal Catalog Service
 * Idempotently seeds built-in meals and builds/updates vector embeddings in MongoDB.
 */

const HealthyMeal = require('../models/HealthyMeal');
const { HEALTHY_MEALS_CATALOG } = require('../data/healthyMealsCatalog');
const { isDBReady } = require('../config/db');
const embeddingService = require('./embeddingService');
const vectorSearchService = require('./vectorSearchService');

let seededPromise = null;

/**
 * Ensures all built-in HealthyMeal entries exist in MongoDB with embeddings
 * matching the active embedding model. Never deletes or modifies user Meal logs.
 */
const ensureMealCatalogSeeded = async ({ forceReindex = false } = {}) => {
  if (!isDBReady()) return { seeded: false, count: 0 };

  const activeCfg = embeddingService.getActiveEmbeddingConfig();

  for (const item of HEALTHY_MEALS_CATALOG) {
    const existing = await HealthyMeal.findOne({ slug: item.slug });
    const needsEmbedding =
      forceReindex ||
      !existing ||
      !Array.isArray(existing.embedding) ||
      existing.embedding.length === 0 ||
      existing.embeddingModel !== activeCfg.model;

    let embedding = existing?.embedding || [];
    let embeddingModel = existing?.embeddingModel || '';

    if (needsEmbedding) {
      const embText = vectorSearchService.buildMealEmbeddingText(item);
      const embRes = await embeddingService.generateEmbedding(embText, { taskType: 'RETRIEVAL_DOCUMENT' });
      embedding = embRes.vector;
      embeddingModel = embRes.model;
    }

    if (!existing) {
      await HealthyMeal.create({
        ...item,
        isEstimated: true,
        embedding,
        embeddingModel
      });
    } else if (needsEmbedding) {
      existing.embedding = embedding;
      existing.embeddingModel = embeddingModel;
      await existing.save();
    }
  }

  const count = await HealthyMeal.countDocuments();
  return { seeded: true, count, embeddingModel: activeCfg.model };
};

const ensureSeededOnce = () => {
  if (!seededPromise) {
    seededPromise = ensureMealCatalogSeeded().catch(err => {
      console.warn('[NutritionHub Meal Catalog Seed Warning]', err.message);
      seededPromise = null;
      return { seeded: false, count: 0 };
    });
  }
  return seededPromise;
};

module.exports = {
  ensureMealCatalogSeeded,
  ensureSeededOnce
};
