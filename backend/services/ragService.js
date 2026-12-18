/**
 * RAG (Retrieval-Augmented Generation) Pipeline Service
 * Handles document cleaning, overlapping chunking, vector ingestion into MongoDB,
 * and semantic retrieval with source metadata attribution.
 */

const NutritionKnowledgeDocument = require('../models/NutritionKnowledgeDocument');
const { NUTRITION_KNOWLEDGE_DOCUMENTS } = require('../data/nutritionKnowledgeBase');
const { isDBReady } = require('../config/db');
const embeddingService = require('./embeddingService');
const vectorSearchService = require('./vectorSearchService');

let ingestedPromise = null;

/**
 * Clean raw text and divide into meaningful overlapping chunks while preserving sentence boundaries.
 */
const chunkDocument = (text, { maxChunkChars = 550, overlapChars = 90 } = {}) => {
  const cleaned = String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!cleaned) return [];
  if (cleaned.length <= maxChunkChars) return [cleaned];

  const sentences = cleaned.split(/(?<=[.!?])\s+|\n+/);
  const chunks = [];
  let current = '';

  for (const sentence of sentences) {
    const trimmed = sentence.trim();
    if (!trimmed) continue;

    if ((current + ' ' + trimmed).trim().length <= maxChunkChars) {
      current = current ? `${current} ${trimmed}` : trimmed;
    } else {
      if (current) chunks.push(current);
      const overlap = current.length > overlapChars ? current.slice(-overlapChars).trim() : '';
      current = overlap ? `${overlap} ${trimmed}` : trimmed;
      if (current.length > maxChunkChars * 1.5) {
        chunks.push(current.slice(0, maxChunkChars));
        current = current.slice(maxChunkChars - overlapChars).trim();
      }
    }
  }

  if (current) chunks.push(current);
  return chunks;
};

/**
 * Ingests all curated nutrition knowledge documents into MongoDB with vector embeddings.
 * Idempotent: only inserts missing chunks or refreshes embeddings if the embedding model changed.
 */
const ensureKnowledgeBaseIngested = async ({ forceReindex = false } = {}) => {
  if (!isDBReady()) return { ingested: false, chunksCount: 0 };

  const activeCfg = embeddingService.getActiveEmbeddingConfig();

  for (const doc of NUTRITION_KNOWLEDGE_DOCUMENTS) {
    const chunks = chunkDocument(doc.content);
    for (let i = 0; i < chunks.length; i++) {
      const chunkId = `${doc.docId}#chunk-${i}`;
      const chunkText = chunks[i];
      const existing = await NutritionKnowledgeDocument.findOne({ chunkId });

      const needsEmbedding =
        forceReindex ||
        !existing ||
        !Array.isArray(existing.embedding) ||
        existing.embedding.length === 0 ||
        existing.embeddingModel !== activeCfg.model;

      let embedding = existing?.embedding || [];
      let embeddingModel = existing?.embeddingModel || '';

      if (needsEmbedding) {
        const textToEmbed = `${doc.title} | ${doc.category} | ${(doc.tags || []).join(', ')} | ${chunkText}`;
        const embRes = await embeddingService.generateEmbedding(textToEmbed, {
          taskType: 'RETRIEVAL_DOCUMENT'
        });
        embedding = embRes.vector;
        embeddingModel = embRes.model;
      }

      if (!existing) {
        await NutritionKnowledgeDocument.create({
          chunkId,
          docId: doc.docId,
          title: doc.title,
          category: doc.category,
          source: doc.source,
          sourceUrl: doc.sourceUrl || '',
          tags: doc.tags || [],
          chunkIndex: i,
          content: chunkText,
          embedding,
          embeddingModel
        });
      } else if (needsEmbedding) {
        existing.content = chunkText;
        existing.embedding = embedding;
        existing.embeddingModel = embeddingModel;
        await existing.save();
      }
    }
  }

  const chunksCount = await NutritionKnowledgeDocument.countDocuments();
  return { ingested: true, chunksCount, embeddingModel: activeCfg.model };
};

const ensureIngestedOnce = () => {
  if (!ingestedPromise) {
    ingestedPromise = ensureKnowledgeBaseIngested().catch(err => {
      console.warn('[NutritionHub RAG Ingestion Warning]', err.message);
      ingestedPromise = null;
      return { ingested: false, chunksCount: 0 };
    });
  }
  return ingestedPromise;
};

/**
 * Retrieve semantically relevant knowledge chunks with source metadata.
 */
const retrieveRelevantKnowledge = async (query, { topK = 4, minScore = 0.22, category = '' } = {}) => {
  if (!isDBReady()) return [];
  await ensureIngestedOnce();
  return vectorSearchService.searchKnowledgeChunks({ query, topK, minScore, category });
};

module.exports = {
  chunkDocument,
  ensureKnowledgeBaseIngested,
  ensureIngestedOnce,
  retrieveRelevantKnowledge
};
