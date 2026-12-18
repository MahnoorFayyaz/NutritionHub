const mongoose = require('./_mongoose');

const WaterLogSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  date: {
    type: String, // YYYY-MM-DD
    required: true
  },
  amountMl: {
    type: Number,
    default: 250
  },
  loggedAt: {
    type: Date,
    default: Date.now
  }
});

module.exports = mongoose.model('WaterLog', WaterLogSchema);
