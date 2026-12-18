const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const { authMiddleware } = require('../middleware/auth');
const { isDBReady } = require('../config/db');
const {
  normalizePhoneE164,
  isValidTimezone,
  sanitizeText,
  parseBoundedNumber
} = require('../middleware/security');
const n8nWebhookService = require('../services/n8nWebhookService');
const wahaService = require('../services/wahaService');
const chatwootService = require('../services/chatwootService');

const User = require('../models/User');
const Profile = require('../models/Profile');
const Goal = require('../models/Goal');
const NotificationPreference = require('../models/NotificationPreference');
const NotificationLog = require('../models/NotificationLog');

// Update Profile
router.post('/update', authMiddleware, async (req, res) => {
  if (!isDBReady()) return res.status(503).json({ success: false, message: 'Database unavailable.' });

  try {
    const fullName = sanitizeText(req.body.fullName, 120);
    const age = parseBoundedNumber(req.body.age, { min: 10, max: 120, fallback: undefined });
    const gender = sanitizeText(req.body.gender, 40);
    const heightCm = parseBoundedNumber(req.body.heightCm, { min: 50, max: 280, fallback: undefined });
    const weightKg = parseBoundedNumber(req.body.weightKg, { min: 20, max: 400, fallback: undefined });
    const lifestylePreferences = sanitizeText(req.body.lifestylePreferences, 400);
    const timezone = req.body.timezone !== undefined
      ? (isValidTimezone(req.body.timezone) ? req.body.timezone.trim() : null)
      : undefined;

    if (age === null || heightCm === null || weightKg === null || timezone === null) {
      return res.status(400).json({ success: false, message: 'Invalid profile values or timezone provided.' });
    }

    const update = {};
    if (fullName) update.fullName = fullName;
    if (age !== undefined) update.age = age;
    if (gender) update.gender = gender;
    if (heightCm !== undefined) update.heightCm = heightCm;
    if (weightKg !== undefined) update.weightKg = weightKg;
    if (req.body.lifestylePreferences !== undefined) update.lifestylePreferences = lifestylePreferences;
    if (timezone !== undefined) update.timezone = timezone;

    const [profile, user, notif] = await Promise.all([
      Profile.findOneAndUpdate({ userId: req.user.id }, update, { new: true }),
      User.findById(req.user.id).select('email'),
      NotificationPreference.findOne({ userId: req.user.id })
    ]);

    if (timezone !== undefined && notif) {
      notif.timezone = timezone;
      await notif.save();
    }

    if (user && profile) {
      n8nWebhookService.dispatchAsync(() => chatwootService.syncContact({
        userId: req.user.id,
        fullName: profile.fullName,
        email: user.email,
        phoneNumber: notif?.whatsappNumber || ''
      }));
    }

    res.json({ success: true, profile });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to update profile.' });
  }
});

// Update Goals
router.post('/goals', authMiddleware, async (req, res) => {
  if (!isDBReady()) return res.status(503).json({ success: false, message: 'Database unavailable.' });

  try {
    const dailySteps = parseBoundedNumber(req.body.dailySteps, { min: 500, max: 100000, fallback: undefined });
    const dailyWaterMl = parseBoundedNumber(req.body.dailyWaterMl, { min: 250, max: 10000, fallback: undefined });
    const dailyCalories = parseBoundedNumber(req.body.dailyCalories, { min: 800, max: 10000, fallback: undefined });
    const sleepHours = parseBoundedNumber(req.body.sleepHours, { min: 3, max: 16, fallback: undefined });

    if ([dailySteps, dailyWaterMl, dailyCalories, sleepHours].includes(null)) {
      return res.status(400).json({ success: false, message: 'One or more goal targets are out of valid bounds.' });
    }

    const update = {};
    if (dailySteps !== undefined) update.dailySteps = dailySteps;
    if (dailyWaterMl !== undefined) update.dailyWaterMl = dailyWaterMl;
    if (dailyCalories !== undefined) update.dailyCalories = dailyCalories;
    if (sleepHours !== undefined) update.sleepHours = sleepHours;

    const goals = await Goal.findOneAndUpdate(
      { userId: req.user.id },
      update,
      { new: true, upsert: true }
    );
    res.json({ success: true, goals });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to update goals.' });
  }
});

// Update Notification Preferences & Consent
router.post('/notifications', authMiddleware, async (req, res) => {
  if (!isDBReady()) return res.status(503).json({ success: false, message: 'Database unavailable.' });

  try {
    const rawPhone = typeof req.body.whatsappNumber === 'string' ? req.body.whatsappNumber.trim() : '';
    const normalizedPhone = rawPhone ? normalizePhoneE164(rawPhone) : '';
    const whatsappOptIn = Boolean(req.body.whatsappOptIn);

    if (rawPhone && !normalizedPhone) {
      return res.status(400).json({
        success: false,
        message: 'Invalid WhatsApp phone number. Please include country code (e.g. +15551234567).'
      });
    }

    if (whatsappOptIn && !normalizedPhone) {
      return res.status(400).json({
        success: false,
        message: 'A valid WhatsApp phone number is required to enable WhatsApp notifications.'
      });
    }

    const calorieReminderTime = /^\d{2}:\d{2}$/.test(req.body.calorieReminderTime || '')
      ? req.body.calorieReminderTime
      : '20:00';

    const timezone = req.body.timezone !== undefined
      ? (isValidTimezone(req.body.timezone) ? req.body.timezone.trim() : null)
      : undefined;

    if (timezone === null) {
      return res.status(400).json({ success: false, message: 'Invalid timezone identifier.' });
    }

    const update = {
      whatsappNumber: normalizedPhone || '',
      whatsappOptIn,
      calorieReminder: Boolean(req.body.calorieReminder),
      calorieReminderTime,
      calorieLimitAlert: req.body.calorieLimitAlert !== undefined ? Boolean(req.body.calorieLimitAlert) : true,
      activityReminder: Boolean(req.body.activityReminder),
      hydrationReminder: Boolean(req.body.hydrationReminder),
      inactivityReminder: Boolean(req.body.inactivityReminder),
      weeklyReportReminder: Boolean(req.body.weeklyReportReminder),
      achievementAlerts: Boolean(req.body.achievementAlerts),
      ...(timezone ? { timezone } : {})
    };

    const [notif, user, profile] = await Promise.all([
      NotificationPreference.findOneAndUpdate(
        { userId: req.user.id },
        update,
        { new: true, upsert: true }
      ),
      User.findById(req.user.id).select('email'),
      Profile.findOne({ userId: req.user.id })
    ]);

    if (timezone && profile) {
      profile.timezone = timezone;
      await profile.save();
    }

    if (user) {
      n8nWebhookService.dispatchAsync(() => chatwootService.syncContact({
        userId: req.user.id,
        fullName: profile?.fullName || '',
        email: user.email,
        phoneNumber: normalizedPhone || ''
      }));
    }

    res.json({ success: true, notif });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to update notification preferences.' });
  }
});

// Notification audit history for current user
router.get('/notifications/history', authMiddleware, async (req, res) => {
  if (!isDBReady()) return res.status(503).json({ success: false, message: 'Database unavailable.' });

  try {
    const logs = await NotificationLog.find({ userId: req.user.id })
      .sort({ createdAt: -1 })
      .limit(20)
      .select('eventType milestoneId dateKey status recipientMasked createdAt');
    res.json({ success: true, logs });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Unable to load notification history.' });
  }
});

// Safe integration readiness status (exposes zero secrets/tokens)
router.get('/integrations-status', authMiddleware, async (req, res) => {
  try {
    const [n8n, waha, chatwoot] = await Promise.all([
      n8nWebhookService.checkN8nStatus(),
      wahaService.checkWahaStatus(),
      chatwootService.checkChatwootReachability()
    ]);

    res.json({
      success: true,
      integrations: {
        n8n,
        waha,
        chatwoot
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Unable to check integration status.' });
  }
});

// Change Password
router.post('/password', authMiddleware, async (req, res) => {
  if (!isDBReady()) return res.status(503).json({ success: false, message: 'Database unavailable.' });

  try {
    const { currentPassword, newPassword } = req.body;
    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string' || newPassword.length < 6) {
      return res.status(400).json({ success: false, message: 'New password must be at least 6 characters.' });
    }

    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) {
      return res.status(400).json({ success: false, message: 'Current password incorrect.' });
    }

    user.password = await bcrypt.hash(newPassword, 10);
    await user.save();
    res.json({ success: true, message: 'Password updated successfully.' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to update password.' });
  }
});

module.exports = router;
