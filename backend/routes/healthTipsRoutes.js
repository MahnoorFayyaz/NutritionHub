const express = require('express');
const router = express.Router();
const { authMiddleware } = require('../middleware/auth');
const { isDBReady } = require('../config/db');
const Profile = require('../models/Profile');
const n8nWebhookService = require('../services/n8nWebhookService');
const { buildDailyTips } = require('../services/dailyHealthTipsService');

router.get('/daily', authMiddleware, async (req, res) => {
  try {
    let timezone = 'UTC';
    if (isDBReady()) {
      const profile = await Profile.findOne({ userId: req.user.id }).select('timezone');
      if (profile?.timezone) timezone = profile.timezone;
    }
    const dateKey = n8nWebhookService.getUserLocalDate(timezone);
    res.json({
      success: true,
      timezone,
      ...buildDailyTips(dateKey)
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Unable to load daily health tips.' });
  }
});

module.exports = router;
