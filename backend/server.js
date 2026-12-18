require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const express = require('express');
const cors = require('cors');
const path = require('path');

const { connectDB } = require('./config/db');
const { authMiddleware, safeCompareSecret } = require('./middleware/auth');
const { createRateLimiter } = require('./middleware/security');
const chatwootService = require('./services/chatwootService');
const mealCatalogService = require('./services/mealCatalogService');
const ragService = require('./services/ragService');
const healthService = require('./services/healthService');
const User = require('./models/User');
const Profile = require('./models/Profile');
const NotificationPreference = require('./models/NotificationPreference');
const { isDBReady } = require('./config/db');

// Route Handlers
const authRoutes = require('./routes/authRoutes');
const dashboardRoutes = require('./routes/dashboardRoutes');
const wellnessRoutes = require('./routes/wellnessRoutes');
const mealsCatalogRoutes = require('./routes/mealsCatalogRoutes');
const activityRoutes = require('./routes/activityRoutes');
const assistantRoutes = require('./routes/assistantRoutes');
const reportsRoutes = require('./routes/reportsRoutes');
const n8nRoutes = require('./routes/n8nRoutes');
const profileRoutes = require('./routes/profileRoutes');
const chatwootAgentBotRoutes = require('./routes/chatwootAgentBotRoutes');
const healthTipsRoutes = require('./routes/healthTipsRoutes');

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware (capture rawBody for Chatwoot HMAC verification)
app.use(cors());
app.use(express.json({
  limit: '1mb',
  verify: (req, res, buf) => {
    req.rawBody = buf.toString('utf8');
  }
}));
app.use(express.urlencoded({ extended: true }));

// Connect to MongoDB, then initialize built-in meal catalog & RAG knowledge vectors
connectDB().then(() => {
  if (isDBReady()) {
    mealCatalogService.ensureSeededOnce();
    ragService.ensureIngestedOnce();
  }
});

const webhookRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 120,
  keyPrefix: 'webhook',
  message: 'Webhook rate limit exceeded.'
});

// API Health Check
app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    platform: 'NutritionHub API',
    databaseConnected: isDBReady(),
    time: new Date().toISOString()
  });
});

// Mount Routes
app.use('/api/auth', authRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/wellness', wellnessRoutes);
app.use('/api/healthy-meals', mealsCatalogRoutes);
app.use('/api/activity', activityRoutes);
app.use('/api/tips', healthTipsRoutes);
app.use('/api/assistant', assistantRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api/n8n', n8nRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/chatwoot/agent-bot', chatwootAgentBotRoutes);

// Google Health & Fitbit OAuth 2.0 Callbacks
app.get(['/auth/google/callback', '/api/activity/google/callback'], async (req, res) => {
  try {
    const result = await healthService.handleGoogleOAuthCallback(req.query);
    return res.redirect(`/?view=activity&provider=google_health&oauth=${encodeURIComponent(result.status)}`);
  } catch (err) {
    return res.redirect('/?view=activity&provider=google_health&oauth=error');
  }
});

app.get(['/auth/fitbit/callback', '/api/activity/fitbit/callback'], async (req, res) => {
  try {
    const result = await healthService.handleFitbitOAuthCallback(req.query);
    return res.redirect(`/?view=activity&provider=fitbit&oauth=${encodeURIComponent(result.status)}`);
  } catch (err) {
    return res.redirect('/?view=activity&provider=fitbit&oauth=error');
  }
});

// Safe Public Chatwoot Widget Configuration (exposes zero API tokens)
app.get('/api/chatwoot/config', (req, res) => {
  res.json(chatwootService.getPublicWidgetConfig());
});

// Authenticated Chatwoot Widget Identity (computes HMAC server-side if configured)
app.get('/api/chatwoot/identity', authMiddleware, async (req, res) => {
  if (!isDBReady()) return res.json({ enabled: false });

  try {
    const [user, profile, notif] = await Promise.all([
      User.findById(req.user.id).select('email'),
      Profile.findOne({ userId: req.user.id }),
      NotificationPreference.findOne({ userId: req.user.id })
    ]);

    if (!user) return res.status(404).json({ success: false, message: 'User not found.' });

    const identity = chatwootService.getAuthenticatedWidgetIdentity({
      userId: req.user.id,
      fullName: profile?.fullName || '',
      email: user.email,
      phoneNumber: notif?.whatsappNumber || ''
    });

    res.json(identity);
  } catch (err) {
    res.status(500).json({ success: false, message: 'Unable to resolve support identity.' });
  }
});

// Chatwoot Webhook Endpoint (verified and deduplicated)
app.post('/api/chatwoot/webhook', webhookRateLimiter, async (req, res) => {
  try {
    const authCheck = chatwootService.verifyChatwootWebhookRequest(req);
    if (!authCheck.valid) {
      return res.status(authCheck.statusCode).json({ success: false, message: authCheck.reason });
    }

    const result = await chatwootService.handleChatwootWebhook(req.body);
    res.status(result.statusCode || 200).json({ status: 'ok', result });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Chatwoot webhook processing error.' });
  }
});

// Optional WAHA Inbound Webhook -> Chatwoot API Inbox Bridge Endpoint
app.post('/api/waha/webhook', webhookRateLimiter, async (req, res) => {
  try {
    const expectedSecret = process.env.WAHA_WEBHOOK_SECRET || '';
    if (!expectedSecret || expectedSecret === 'your_waha_webhook_secret') {
      return res.status(503).json({ success: false, message: 'WAHA_WEBHOOK_SECRET is not configured.' });
    }

    const provided = req.headers['x-waha-secret'] || req.headers['x-webhook-secret'] || '';
    if (!safeCompareSecret(String(provided), expectedSecret)) {
      return res.status(401).json({ success: false, message: 'Invalid WAHA webhook authentication.' });
    }

    const result = await chatwootService.handleWahaInboundToChatwoot(req.body);
    res.json({ status: 'ok', result });
  } catch (err) {
    res.status(500).json({ success: false, message: 'WAHA webhook processing error.' });
  }
});

// Serve Frontend (React Single Page Application)
const clientBuildPath = path.join(__dirname, '../frontend');
app.use(express.static(clientBuildPath));

// Fallback all other GET routes to the React SPA index
app.get('*', (req, res) => {
  res.sendFile(path.join(clientBuildPath, 'index.html'));
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('[NutritionHub Express Error]', err.message);
  res.status(500).json({ success: false, message: 'Internal Server Error' });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`====================================================`);
    console.log(` ðŸŒ¿ NutritionHub API Server running on port ${PORT}`);
    console.log(` ðŸš€ Endpoint: http://localhost:${PORT}`);
    console.log(` ðŸ’¬ WAHA: ${process.env.WAHA_API_URL || 'http://localhost:3000'}`);
    console.log(` ðŸ”„ n8n: ${process.env.N8N_BASE_URL || 'http://localhost:5678'}`);
    console.log(` ðŸ›Ÿ Chatwoot: ${process.env.CHATWOOT_BASE_URL || 'http://localhost:3009'}`);
    console.log(`====================================================`);
  });
}

module.exports = app;


