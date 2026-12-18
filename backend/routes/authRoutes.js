const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const User = require('../models/User');
const Profile = require('../models/Profile');
const Goal = require('../models/Goal');
const NotificationPreference = require('../models/NotificationPreference');
const HealthConnection = require('../models/HealthConnection');
const { isDBReady } = require('../config/db');
const { authMiddleware, JWT_SECRET } = require('../middleware/auth');
const habitService = require('../services/habitService');
const {
  createRateLimiter,
  isValidEmail,
  normalizePhoneE164,
  isValidTimezone,
  sanitizeText,
  parseBoundedNumber
} = require('../middleware/security');
const n8nWebhookService = require('../services/n8nWebhookService');
const chatwootService = require('../services/chatwootService');

const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 25,
  keyPrefix: 'auth',
  message: 'Too many authentication attempts. Please try again later.'
});

const requireDatabase = (res) => {
  if (!isDBReady()) {
    res.status(503).json({
      success: false,
      message: 'Database connection is currently unavailable.'
    });
    return false;
  }
  return true;
};

/**
 * Register new user
 */
router.post('/register', authRateLimiter, async (req, res) => {
  if (!requireDatabase(res)) return;

  try {
    const fullName = sanitizeText(req.body.fullName, 120);
    const email = sanitizeText(req.body.email, 254).toLowerCase();
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    const whatsappOptIn = Boolean(req.body.whatsappOptIn);
    const rawPhone = req.body.whatsappNumber || '';
    const normalizedPhone = rawPhone ? normalizePhoneE164(rawPhone) : '';
    const timezone = isValidTimezone(req.body.timezone) ? req.body.timezone.trim() : 'UTC';

    if (!fullName || !isValidEmail(email) || password.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Valid full name, email address, and a password of at least 6 characters are required.'
      });
    }

    if (rawPhone && !normalizedPhone) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid phone number including country code (e.g. +15551234567).'
      });
    }

    if (whatsappOptIn && !normalizedPhone) {
      return res.status(400).json({
        success: false,
        message: 'A valid WhatsApp phone number is required when opting in to WhatsApp notifications.'
      });
    }

    const existing = await User.findOne({ email });
    if (existing) {
      return res.status(409).json({ success: false, message: 'Email is already registered.' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const user = await User.create({ email, password: hashedPassword });

    const profile = await Profile.create({
      userId: user._id,
      fullName,
      timezone,
      onboardingCompleted: false
    });
    await Goal.create({
      userId: user._id,
      dailySteps: 9000,
      dailyCalories: 1900,
      dailyWaterMl: 2000,
      sleepHours: 8.0
    });
    await NotificationPreference.create({
      userId: user._id,
      whatsappNumber: normalizedPhone || '',
      whatsappOptIn,
      timezone,
      calorieReminder: true,
      calorieReminderTime: '20:00',
      calorieLimitAlert: true,
      activityReminder: true,
      hydrationReminder: true,
      inactivityReminder: true,
      weeklyReportReminder: true,
      achievementAlerts: true
    });
    await HealthConnection.create({ userId: user._id, provider: 'google_health', isConnected: false });

    await habitService.ensurePredefinedHabitsForUser(user._id, {
      dailySteps: 9000,
      dailyWaterMl: 2000,
      sleepHours: 8.0
    });

    const token = jwt.sign({ id: String(user._id), email: user.email }, JWT_SECRET, { expiresIn: '7d' });

    // Non-blocking outbound automation and CRM contact sync
    if (whatsappOptIn && normalizedPhone) {
      n8nWebhookService.dispatchAsync(() => n8nWebhookService.triggerUserRegisteredEvent(user._id));
    }
    n8nWebhookService.dispatchAsync(() => chatwootService.syncContact({
      userId: user._id,
      fullName: profile.fullName,
      email: user.email,
      phoneNumber: normalizedPhone || ''
    }));

    res.status(201).json({
      success: true,
      token,
      user: {
        id: String(user._id),
        email: user.email,
        fullName: profile.fullName,
        onboardingCompleted: false
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Registration failed.' });
  }
});

/**
 * Login user
 */
router.post('/login', authRateLimiter, async (req, res) => {
  if (!requireDatabase(res)) return;

  try {
    const email = sanitizeText(req.body.email, 254).toLowerCase();
    const password = typeof req.body.password === 'string' ? req.body.password : '';

    if (!isValidEmail(email) || !password) {
      return res.status(400).json({ success: false, message: 'Valid email and password are required.' });
    }

    const user = await User.findOne({ email });
    if (!user) {
      return res.status(401).json({ success: false, message: 'Invalid email or password.' });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Invalid email or password.' });
    }

    const profile = await Profile.findOne({ userId: user._id });
    const token = jwt.sign({ id: String(user._id), email: user.email }, JWT_SECRET, { expiresIn: '7d' });

    res.json({
      success: true,
      token,
      user: {
        id: String(user._id),
        email: user.email,
        fullName: profile?.fullName || user.email.split('@')[0],
        onboardingCompleted: Boolean(profile?.onboardingCompleted)
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Sign in failed.' });
  }
});

/**
 * Get current user profile & targets
 */
router.get('/me', authMiddleware, async (req, res) => {
  if (!requireDatabase(res)) return;

  try {
    const [user, profile, goals, notif, health] = await Promise.all([
      User.findById(req.user.id).select('-password'),
      Profile.findOne({ userId: req.user.id }),
      Goal.findOne({ userId: req.user.id }),
      NotificationPreference.findOne({ userId: req.user.id }),
      HealthConnection.findOne({ userId: req.user.id })
    ]);

    if (!user) {
      return res.status(404).json({ success: false, message: 'User account not found.' });
    }

    res.json({
      success: true,
      user,
      profile,
      goals,
      notif,
      health
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Unable to load account details.' });
  }
});

/**
 * Complete onboarding
 */
router.post('/onboarding', authMiddleware, async (req, res) => {
  if (!requireDatabase(res)) return;

  try {
    const fullName = sanitizeText(req.body.fullName, 120);
    const age = parseBoundedNumber(req.body.age, { min: 10, max: 120, fallback: 25 });
    const gender = sanitizeText(req.body.gender, 40) || 'Prefer not to say';
    const heightCm = parseBoundedNumber(req.body.heightCm, { min: 50, max: 280, fallback: 170 });
    const weightKg = parseBoundedNumber(req.body.weightKg, { min: 20, max: 400, fallback: 65 });
    const activityLevel = sanitizeText(req.body.activityLevel, 40) || 'Moderate';
    const lifestylePreferences = sanitizeText(req.body.lifestylePreferences, 400);
    const timezone = isValidTimezone(req.body.timezone) ? req.body.timezone.trim() : 'UTC';

    const dailySteps = parseBoundedNumber(req.body.dailySteps, { min: 500, max: 100000, fallback: 9000 });
    const dailyWaterMl = parseBoundedNumber(req.body.dailyWaterMl, { min: 250, max: 10000, fallback: 2000 });
    const dailyCalories = parseBoundedNumber(req.body.dailyCalories, { min: 800, max: 10000, fallback: 1900 });
    const sleepHours = parseBoundedNumber(req.body.sleepHours, { min: 3, max: 16, fallback: 8 });

    const whatsappOptIn = Boolean(req.body.whatsappOptIn);
    const rawPhone = typeof req.body.whatsappNumber === 'string' ? req.body.whatsappNumber.trim() : '';
    const normalizedPhone = rawPhone ? normalizePhoneE164(rawPhone) : '';
    const calorieReminderTime = /^\d{2}:\d{2}$/.test(req.body.calorieReminderTime || '')
      ? req.body.calorieReminderTime
      : '20:00';

    if ([age, heightCm, weightKg, dailySteps, dailyWaterMl, dailyCalories, sleepHours].includes(null)) {
      return res.status(400).json({ success: false, message: 'One or more numeric goal/profile values are out of range.' });
    }

    if (rawPhone && !normalizedPhone) {
      return res.status(400).json({ success: false, message: 'Invalid WhatsApp phone number. Include country code.' });
    }

    if (whatsappOptIn && !normalizedPhone) {
      return res.status(400).json({ success: false, message: 'WhatsApp number is required when opting in to reminders.' });
    }

    const [user, profile] = await Promise.all([
      User.findById(req.user.id).select('-password'),
      Profile.findOneAndUpdate(
        { userId: req.user.id },
        {
          ...(fullName ? { fullName } : {}),
          age,
          gender,
          heightCm,
          weightKg,
          activityLevel,
          lifestylePreferences,
          timezone,
          onboardingCompleted: true
        },
        { upsert: true, new: true }
      )
    ]);

    await Goal.findOneAndUpdate(
      { userId: req.user.id },
      { dailySteps, dailyWaterMl, dailyCalories, sleepHours },
      { upsert: true }
    );

    await NotificationPreference.findOneAndUpdate(
      { userId: req.user.id },
      {
        whatsappNumber: normalizedPhone || '',
        whatsappOptIn,
        timezone,
        calorieReminderTime
      },
      { upsert: true }
    );

    if (whatsappOptIn && normalizedPhone) {
      n8nWebhookService.dispatchAsync(() => n8nWebhookService.triggerUserRegisteredEvent(req.user.id));
    }

    if (user) {
      n8nWebhookService.dispatchAsync(() => chatwootService.syncContact({
        userId: req.user.id,
        fullName: profile?.fullName || fullName,
        email: user.email,
        phoneNumber: normalizedPhone || ''
      }));
    }

    res.json({ success: true, message: 'Onboarding completed successfully.' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to save onboarding details.' });
  }
});

module.exports = router;
