const mongoose = require('./_mongoose');

const NutritionKnowledgeDocumentSchema = new mongoose.Schema({
  chunkId: { type: String, required: true, unique: true },
  docId: { type: String, required: true, index: true },
  title: { type: String, required: true },
  category: { type: String, required: true, index: true },
  source: { type: String, required: true },
  sourceUrl: { type: String, default: '' },
  tags: { type: [String], default: [] },
  chunkIndex: { type: Number, default: 0 },
  content: { type: String, required: true },
  embedding: { type: [Number], default: [] },
  embeddingModel: { type: String, default: '' }
}, { timestamps: true });

module.exports = mongoose.model('NutritionKnowledgeDocument', NutritionKnowledgeDocumentSchema);
