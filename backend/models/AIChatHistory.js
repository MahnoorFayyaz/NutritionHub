const mongoose = require('./_mongoose');

const AIChatHistorySchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  role: {
    type: String,
    enum: ['user', 'assistant'],
    required: true
  },
  content: {
    type: String,
    required: true
  },
  retrievedSources: {
    type: [{
      title: String,
      category: String,
      source: String,
      score: Number
    }],
    default: []
  },
  safetyFlagged: {
    type: Boolean,
    default: false
  }
}, { timestamps: true });

AIChatHistorySchema.index({ userId: 1, createdAt: -1 });

module.exports = mongoose.model('AIChatHistory', AIChatHistorySchema);
