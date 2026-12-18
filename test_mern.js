/**
 * NutritionHub MERN Architecture Verification Test Suite
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const wahaService = require('./backend/services/wahaService');
const aiService = require('./backend/services/aiService');
const chatwootService = require('./backend/services/chatwootService');
const n8nWebhookService = require('./backend/services/n8nWebhookService');

async function runMernTests() {
  console.log('========================================================');
  console.log(' 🌿 NutritionHub MERN Architecture Verification Suite');
  console.log('========================================================');

  // Test 1: Verify React Frontend Files & No Insecure Demo Fallbacks
  const indexHtml = path.join(__dirname, 'frontend/index.html');
  const appJsx = path.join(__dirname, 'frontend/src/App.jsx');
  assert(fs.existsSync(indexHtml) && fs.existsSync(appJsx), 'React frontend files missing');
  const jsxContent = fs.readFileSync(appJsx, 'utf8');
  assert(!jsxContent.includes("|| 'demo_jwt_token_2026'"), 'Insecure demo token fallback found in App.jsx');
  console.log('✅ PASS [1/7]: React 18 SPA components verified (index.html + App.jsx).');

  // Test 2: Verify WAHA Service Validation & Honest Failure Reporting (No Fake Success)
  const invalidPhoneRes = await wahaService.sendWahaMessage('123', 'Hello');
  assert.strictEqual(invalidPhoneRes.success, false, 'Invalid phone should fail');
  assert.strictEqual(invalidPhoneRes.delivered, false, 'Invalid phone must not report delivered');
  console.log('✅ PASS [2/7]: WAHA validation and honest delivery status verified.');

  // Test 3: Verify Gemini AI Service
  const insight = await aiService.generateDailyInsight(
    'Alex', 6900, 9000, 1480, 1900, 5, 8, 'Oatmeal, Chicken karahi + roti'
  );
  assert(insight && insight.length > 10, 'Gemini AI service failed');
  console.log(`✅ PASS [3/7]: AI wellness insight engine verified ("${insight.slice(0, 55)}...")`);

  // Test 4: Verify Chatwoot Widget Config Exposes Zero API Secrets
  const widgetCfg = chatwootService.getPublicWidgetConfig();
  assert.strictEqual(widgetCfg.apiAccessToken, undefined, 'API token leaked in public widget config');
  assert.strictEqual(widgetCfg.identityToken, undefined, 'Identity token leaked in public widget config');
  console.log(`✅ PASS [4/7]: Chatwoot public config verified (enabled=${widgetCfg.enabled}).`);

  // Test 5: Verify n8n Consent & Phone Guardrails
  const noConsent = await n8nWebhookService.sendEventToN8n({
    userId: '507f1f77bcf86cd799439011',
    eventType: 'user.registered',
    dedupeKey: 'user.registered:test',
    dateKey: '2026-12-08',
    phone: '+15551234567',
    consentGranted: false,
    message: 'Welcome!'
  });
  assert.strictEqual(noConsent.acceptedByWebhook, false);
  assert.strictEqual(noConsent.skipped, true);
  console.log('✅ PASS [5/7]: n8n outbound event consent & validation guardrails verified.');

  // Test 6: Verify All Mongoose Schemas Including NotificationLog
  const User = require('./backend/models/User');
  const Profile = require('./backend/models/Profile');
  const Meal = require('./backend/models/Meal');
  const Habit = require('./backend/models/Habit');
  const NotificationPreference = require('./backend/models/NotificationPreference');
  const NotificationLog = require('./backend/models/NotificationLog');
  assert(User && Profile && Meal && Habit && NotificationPreference && NotificationLog);
  console.log('✅ PASS [6/7]: MongoDB Mongoose schemas (including NotificationLog) verified.');

  // Test 7: Verify All 5 Importable n8n Workflow JSON Files
  const workflowFiles = [
    '01-nutritionhub-event-receiver.json',
    '02-whatsapp-welcome-notification.json',
    '03-daily-no-food-logged-reminder.json',
    '04-calorie-limit-alert.json',
    '05-fitness-milestone-notification.json'
  ];
  for (const file of workflowFiles) {
    const raw = fs.readFileSync(path.join(__dirname, 'n8n/workflows', file), 'utf8');
    const parsed = JSON.parse(raw);
    assert(Array.isArray(parsed.nodes) && parsed.nodes.length >= 4, `Invalid nodes in ${file}`);
    assert(parsed.connections && typeof parsed.connections === 'object', `Invalid connections in ${file}`);
    assert(!raw.includes('http://localhost:'), `Docker workflow ${file} must not use localhost`);
  }
  console.log('✅ PASS [7/7]: All 5 n8n workflow JSON files parsed and validated.');

  console.log('\n========================================================');
  console.log(' 🚀 ALL NUTRITIONHUB VERIFICATION CHECKS PASSED!');
  console.log('========================================================\n');
}

runMernTests().catch(err => {
  console.error('Test error:', err);
  process.exit(1);
});
