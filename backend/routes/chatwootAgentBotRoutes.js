const express = require('express');
const crypto = require('crypto');
const router = express.Router();

const { isDBReady } = require('../config/db');
const { sanitizeText } = require('../middleware/security');
const n8nWebhookService = require('../services/n8nWebhookService');

const Profile = require('../models/Profile');
const Goal = require('../models/Goal');
const DailyActivity = require('../models/DailyActivity');
const Meal = require('../models/Meal');
const WaterLog = require('../models/WaterLog');
const ExerciseLog = require('../models/ExerciseLog');
const Habit = require('../models/Habit');
const AIChatHistory = require('../models/AIChatHistory');

const aiService = require('../services/aiService');
const ragService = require('../services/ragService');
const mealCatalogService = require('../services/mealCatalogService');

const processedMessages = new Set();
const processingMessages = new Set();

function verifySignature(req) {
  const secret = process.env.CHATWOOT_AGENT_BOT_SECRET;
  const timestamp = req.get('X-Chatwoot-Timestamp');
  const signature = req.get('X-Chatwoot-Signature');

  if (!secret || !timestamp || !signature || typeof req.rawBody !== 'string') {
    return false;
  }

  const timestampNumber = Number(timestamp);

  if (!Number.isFinite(timestampNumber) ||
      Math.abs(Date.now() / 1000 - timestampNumber) > 300) {
    return false;
  }

  const expected = 'sha256=' + crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.${req.rawBody}`)
    .digest('hex');

  const receivedBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);

  return receivedBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(receivedBuffer, expectedBuffer);
}

async function sendBotMessage(conversationId, content) {
  const baseUrl = (process.env.CHATWOOT_BASE_URL || 'http://localhost:3009')
    .replace(/\/+$/, '');
  const accountId = process.env.CHATWOOT_ACCOUNT_ID || '1';
  const token = process.env.CHATWOOT_AGENT_BOT_TOKEN;

  if (!token) {
    throw new Error('Agent Bot token is not configured.');
  }

  const response = await fetch(
    `${baseUrl}/api/v1/accounts/${accountId}/conversations/${conversationId}/messages`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        api_access_token: token
      },
      body: JSON.stringify({
        content,
        message_type: 'outgoing',
        private: false
      }),
      signal: AbortSignal.timeout(15000)
    }
  );

  if (!response.ok) {
    throw new Error(`Chatwoot message API returned HTTP ${response.status}.`);
  }
}

async function handoffToHuman(conversationId) {
  const baseUrl = (process.env.CHATWOOT_BASE_URL || 'http://localhost:3009')
    .replace(/\/+$/, '');
  const accountId = process.env.CHATWOOT_ACCOUNT_ID || '1';
  const token = process.env.CHATWOOT_AGENT_BOT_TOKEN;
  const teamId = 1;

  const headers = {
    'Content-Type': 'application/json',
    api_access_token: token
  };

  const statusResponse = await fetch(
    `${baseUrl}/api/v1/accounts/${accountId}/conversations/${conversationId}`,
    {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ status: 'open' }),
      signal: AbortSignal.timeout(15000)
    }
  );

  if (!statusResponse.ok) {
    throw new Error(`Chatwoot status update returned HTTP ${statusResponse.status}.`);
  }

  const assignmentResponse = await fetch(
    `${baseUrl}/api/v1/accounts/${accountId}/conversations/${conversationId}/assignments`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ team_id: teamId }),
      signal: AbortSignal.timeout(15000)
    }
  );

  if (!assignmentResponse.ok) {
    throw new Error(`Chatwoot team assignment returned HTTP ${assignmentResponse.status}.`);
  }

  console.log(`Chatwoot conversation ${conversationId} assigned to team ${teamId}.`);
}

async function buildUserContext(profile) {
  if (!profile) return {};

  const userId = profile.userId;
  const timezone = profile.timezone || 'UTC';
  const todayStr = n8nWebhookService.getUserLocalDate(timezone);

  const sevenDaysAgo = new Date();
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
  const sevenDaysAgoStr = n8nWebhookService.getUserLocalDate(timezone, sevenDaysAgo);

  const [
    goalsDoc, activityDoc, mealsToday, recentMeals,
    waterLogs, exercisesToday, habits, priorHistory
  ] = await Promise.all([
    Goal.findOne({ userId }),
    DailyActivity.findOne({ userId, date: todayStr }),
    Meal.find({ userId, date: todayStr }).sort({ createdAt: 1 }),
    Meal.find({ userId, date: { $gte: sevenDaysAgoStr } })
      .sort({ date: -1, createdAt: -1 }).limit(15),
    WaterLog.find({ userId, date: todayStr }),
    ExerciseLog.find({ userId, date: todayStr }),
    Habit.find({ userId, enabled: { $ne: false } }),
    AIChatHistory.find({ userId }).sort({ createdAt: -1 }).limit(6)
  ]);

  const goals = goalsDoc || {
    dailySteps: 9000,
    dailyCalories: 1900,
    dailyWaterMl: 2000
  };
  const activity = activityDoc || { steps: 0 };

  const calories = mealsToday.reduce(
    (sum, meal) => sum + (Number(meal.calories) || 0), 0
  );
  const waterMl = waterLogs.reduce(
    (sum, item) => sum + (Number(item.amountMl) || 0), 0
  );

  let bmi = null;
  if (profile.heightCm > 0 && profile.weightKg > 0) {
    const heightM = profile.heightCm / 100;
    bmi = Math.round((profile.weightKg / (heightM * heightM)) * 10) / 10;
  }

  const userContext = {
    userName: profile.fullName || 'Member',
    age: profile.age || null,
    gender: profile.gender || null,
    heightCm: profile.heightCm || null,
    weightKg: profile.weightKg || null,
    bmi,
    activityLevel: profile.activityLevel || null,
    dietaryPreferences: profile.lifestylePreferences || null,
    steps: activity.steps || 0,
    stepGoal: goals.dailySteps || 9000,
    exerciseMinutesToday: exercisesToday.reduce(
      (sum, item) => sum + (item.durationMinutes || 0), 0
    ),
    calories,
    calGoal: goals.dailyCalories || 1900,
    remainingCalories: Math.max(0, (goals.dailyCalories || 1900) - calories),
    proteinG: mealsToday.reduce((sum, item) => sum + (Number(item.proteinG) || 0), 0),
    carbsG: mealsToday.reduce((sum, item) => sum + (Number(item.carbsG) || 0), 0),
    fatG: mealsToday.reduce((sum, item) => sum + (Number(item.fatG) || 0), 0),
    waterMl,
    waterGlasses: Math.floor(waterMl / 250),
    waterGoalGlasses: Math.max(1, Math.floor((goals.dailyWaterMl || 2000) / 250)),
    mealsToday: mealsToday.map(item =>
      `${item.mealTime}: ${item.mealName} (${item.calories} kcal)`
    ),
    recentMealHistory: recentMeals.map(item =>
      `${item.date} ${item.mealTime}: ${item.mealName} (${item.calories} kcal)`
    ),
    habits: habits.map(item => ({ name: item.name, streak: item.streak }))
  };

  const history = priorHistory.reverse().map(item => ({
    role: item.role,
    content: item.content
  }));

  return { userContext, history, userId };
}

router.post('/', async (req, res) => {
  try {
    if (!verifySignature(req)) {
      return res.status(401).json({ success: false, message: 'Invalid webhook signature.' });
    }

    const payload = req.body?.payload || req.body;
    const message = payload?.message || payload;
    const event = req.body?.event || payload?.event;

    if (event !== 'message_created' ||
        (message?.message_type !== 'incoming' && message?.message_type !== 0) ||
        message?.private === true) {
      return res.status(200).json({ status: 'ignored' });
    }

    const inboxId = Number(
      message?.inbox_id ||
      message?.conversation?.inbox_id ||
      payload?.inbox?.id ||
      payload?.conversation?.inbox_id
    );
    const expectedInboxId = Number(process.env.CHATWOOT_AGENT_BOT_INBOX_ID || 3);

    if (inboxId !== expectedInboxId) {
      return res.status(200).json({ status: 'ignored', reason: 'Different inbox.' });
    }

    const conversationId = message?.conversation_id || message?.conversation?.id ||
      payload?.conversation?.id;
    const messageId = String(message?.id || '');
    const senderId = Number(message?.sender?.id || payload?.sender?.id ||
      message?.contact?.id || payload?.contact?.id);
    const userMessage = sanitizeText(message?.content, 2000);

    if (!conversationId || !messageId || !userMessage || !Number.isFinite(senderId)) {
      return res.status(200).json({ status: 'ignored', reason: 'Incomplete message.' });
    }

    if (processedMessages.has(messageId) || processingMessages.has(messageId)) {
      return res.status(200).json({ status: 'duplicate' });
    }

    const requestsHuman = /\b(human|real person|live agent|support agent|talk to someone|speak to someone)\b/i.test(userMessage);

    if (requestsHuman) {
      await handoffToHuman(conversationId);
      await sendBotMessage(conversationId, 'Of course. I am transferring this conversation to our human support team. A support agent will assist you shortly.');
      processedMessages.add(messageId);
      return res.status(200).json({ status: 'handed_off' });
    }

    if (!isDBReady()) {
      return res.status(503).json({ success: false, message: 'Database unavailable.' });
    }

    processingMessages.add(messageId);

    try {
      await Promise.all([
        ragService.ensureIngestedOnce(),
        mealCatalogService.ensureSeededOnce()
      ]);

      const profile = await Profile.findOne({ chatwootContactId: senderId });
      const contextData = await buildUserContext(profile);

      const aiResult = await aiService.chatWithAssistant(
        userMessage,
        contextData.history || [],
        contextData.userContext || {}
      );

      await sendBotMessage(conversationId, aiResult.reply);

      if (contextData.userId) {
        await AIChatHistory.insertMany([
          { userId: contextData.userId, role: 'user', content: userMessage },
          {
            userId: contextData.userId,
            role: 'assistant',
            content: aiResult.reply,
            retrievedSources: aiResult.retrievedSources || [],
            safetyFlagged: Boolean(aiResult.safetyFlagged)
          }
        ]);
      }

      processedMessages.add(messageId);
      if (processedMessages.size > 2000) {
        processedMessages.delete(processedMessages.values().next().value);
      }

      if (aiResult.safetyFlagged) {
        try {
          await handoffToHuman(conversationId);
        } catch (handoffError) {
          console.error('Chatwoot human handoff failed:', handoffError.message);
        }
      }

      return res.status(200).json({ status: 'processed' });
    } finally {
      processingMessages.delete(messageId);
    }
  } catch (error) {
    console.error('Chatwoot Agent Bot error:', error.message);
    return res.status(500).json({ success: false, message: 'Agent Bot processing failed.' });
  }
});

module.exports = router;
