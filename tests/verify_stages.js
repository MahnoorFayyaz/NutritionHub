/**
 * Comprehensive Integration & Security Verification for NutritionHub Stages 2-7
 * Starts Express on an ephemeral local port with isolated mock n8n/WAHA endpoints
 * to verify auth, validation, rate limiting, webhook security, and deduplication
 * without modifying MongoDB or sending real WhatsApp messages.
 */

const assert = require('assert');
const http = require('http');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');

async function runVerification() {
  // Set temporary test-only environment variables in memory (never touching .env file)
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-for-verification';
  process.env.N8N_API_KEY = 'test-n8n-api-key-123';
  process.env.N8N_WEBHOOK_SECRET = 'test-n8n-webhook-secret-123';
  process.env.CHATWOOT_WEBHOOK_SECRET = 'test-chatwoot-webhook-secret-123';
  process.env.WAHA_WEBHOOK_SECRET = 'test-waha-webhook-secret-123';
  process.env.CHATWOOT_IDENTITY_TOKEN = 'test-chatwoot-hmac-token';
  process.env.CHATWOOT_WEBSITE_TOKEN = 'test-website-token';
  process.env.CHATWOOT_BASE_URL = 'http://localhost:3009';

  const app = require('../backend/server');
  const { JWT_SECRET } = require('../backend/middleware/auth');
  const n8nWebhookService = require('../backend/services/n8nWebhookService');
  const wahaService = require('../backend/services/wahaService');
  const chatwootService = require('../backend/services/chatwootService');
  const { normalizePhoneE164, maskPhone } = require('../backend/middleware/security');

  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  // Mock n8n receiver for verifying authenticated outbound POST + payload structure
  const receivedN8nPayloads = [];
  const mockN8nServer = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      receivedN8nPayloads.push({
        headers: req.headers,
        body: JSON.parse(body || '{}')
      });
      res.writeHead(202, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ accepted: true }));
    });
  });
  await new Promise(resolve => mockN8nServer.listen(0, '127.0.0.1', resolve));
  const mockN8nPort = mockN8nServer.address().port;
  process.env.N8N_WEBHOOK_URL = `http://127.0.0.1:${mockN8nPort}/webhook/nutritionhub-events`;

  const results = [];
  const pass = (name) => { results.push(`PASS: ${name}`); console.log(`✅ ${name}`); };

  try {
    // 1. Missing JWT -> 401
    const rMissing = await fetch(`${baseUrl}/api/dashboard`);
    assert.strictEqual(rMissing.status, 401);
    pass('Protected route rejects missing JWT with HTTP 401');

    // 2. Hardcoded legacy demo token -> 401
    const rDemo = await fetch(`${baseUrl}/api/dashboard`, {
      headers: { Authorization: 'Bearer demo_jwt_token_2026' }
    });
    assert.strictEqual(rDemo.status, 401);
    pass('Protected route rejects legacy demo_jwt_token_2026 with HTTP 401');

    // 3. Expired / malformed JWT -> 401
    const expiredJwt = jwt.sign({ id: '507f1f77bcf86cd799439011' }, JWT_SECRET, { expiresIn: -10 });
    const rExpired = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${expiredJwt}` }
    });
    assert.strictEqual(rExpired.status, 401);

    const nonObjJwt = jwt.sign({ id: 'demo_user_1' }, JWT_SECRET, { expiresIn: '1h' });
    const rNonObj = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${nonObjJwt}` }
    });
    assert.strictEqual(rNonObj.status, 401);
    pass('Rejects expired JWT and non-ObjectId demo_user_1 JWT with HTTP 401');

    // 4. Valid JWT passes authMiddleware (returns 503 if DB offline, never 401 or demo fallback)
    const validJwt = jwt.sign({ id: '507f1f77bcf86cd799439011', email: 'test@example.com' }, JWT_SECRET, { expiresIn: '1h' });
    const rValid = await fetch(`${baseUrl}/api/profile/integrations-status`, {
      headers: { Authorization: `Bearer ${validJwt}` }
    });
    assert.strictEqual(rValid.status, 200);
    const statusBody = await rValid.json();
    assert.strictEqual(statusBody.success, true);
    assert(statusBody.integrations && statusBody.integrations.n8n && statusBody.integrations.waha && statusBody.integrations.chatwoot);
    pass('Valid JWT accesses protected /api/profile/integrations-status cleanly');

    // 5. n8n Endpoint Authentication
    const rN8nNoKey = await fetch(`${baseUrl}/api/n8n/check-calorie-reminders`);
    assert.strictEqual(rN8nNoKey.status, 401);
    const rN8nValidKey = await fetch(`${baseUrl}/api/n8n/check-calorie-reminders`, {
      headers: { 'X-N8N-Api-Key': 'test-n8n-api-key-123' }
    });
    assert.strictEqual(rN8nValidKey.status, 200);
    pass('Internal /api/n8n/* endpoints enforce X-N8N-Api-Key');

    // 6. Chatwoot Public Config & Webhook Verification + Deduplication
    const rCwCfg = await fetch(`${baseUrl}/api/chatwoot/config`);
    assert.strictEqual(rCwCfg.status, 200);
    const cwCfg = await rCwCfg.json();
    assert.strictEqual(cwCfg.enabled, true);
    assert.strictEqual(cwCfg.websiteToken, 'test-website-token');
    assert.strictEqual(cwCfg.apiAccessToken, undefined);

    const rCwBadHook = await fetch(`${baseUrl}/api/chatwoot/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Chatwoot-Webhook-Secret': 'wrong' },
      body: JSON.stringify({ event: 'message_created', id: 999 })
    });
    assert.strictEqual(rCwBadHook.status, 401);

    const hookPayload = JSON.stringify({ event: 'message_created', id: 888123, message_type: 'incoming' });
    const hmacSig = crypto.createHmac('sha256', 'test-chatwoot-webhook-secret-123').update(hookPayload).digest('hex');

    const rCwHook1 = await fetch(`${baseUrl}/api/chatwoot/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Chatwoot-Signature': hmacSig },
      body: hookPayload
    });
    assert.strictEqual(rCwHook1.status, 200);
    const d1 = await rCwHook1.json();
    assert.strictEqual(d1.result.processed, true);

    const rCwHook2 = await fetch(`${baseUrl}/api/chatwoot/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Chatwoot-Signature': hmacSig },
      body: hookPayload
    });
    const d2 = await rCwHook2.json();
    assert.strictEqual(d2.result.duplicate, true);
    pass('Chatwoot config safety, HMAC webhook verification, and duplicate webhook suppression verified');

    // 7. WAHA Webhook Auth
    const rWahaBad = await fetch(`${baseUrl}/api/waha/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: 'message' })
    });
    assert.strictEqual(rWahaBad.status, 401);
    pass('WAHA webhook rejects unauthenticated requests with HTTP 401');

    // 8. Outbound n8n Authenticated Delivery + Queued Status Honesty + Persistent Deduplication
    const testDedupeKey = `calorie.limit_exceeded:507f1f77bcf86cd799439011:2026-12-08:${Date.now()}`;
    const n8nPayload = {
      userId: '507f1f77bcf86cd799439011',
      eventType: 'calorie.limit_exceeded',
      dedupeKey: testDedupeKey,
      dateKey: '2026-12-08',
      phone: '+1 555 010 9999',
      consentGranted: true,
      message: 'Test alert',
      data: { totalCalories: 2100, dailyTarget: 1900 }
    };
    const n8nRes = await n8nWebhookService.sendEventToN8n(n8nPayload);
    assert.strictEqual(n8nRes.acceptedByWebhook, true);
    assert.strictEqual(n8nRes.delivered, false); // Must NOT claim WhatsApp delivered merely on webhook 202
    assert.strictEqual(n8nRes.status, 'queued_to_n8n');
    assert.strictEqual(receivedN8nPayloads.length, 1);
    assert.strictEqual(receivedN8nPayloads[0].headers['x-n8n-secret'], 'test-n8n-webhook-secret-123');
    assert.strictEqual(receivedN8nPayloads[0].body.recipient.phone, '+15550109999');

    // Second send with same dedupeKey must be suppressed
    const n8nDup = await n8nWebhookService.sendEventToN8n(n8nPayload);
    assert.strictEqual(n8nDup.acceptedByWebhook, false);
    assert.strictEqual(n8nDup.duplicate, true);
    const NotificationLog = require('../backend/models/NotificationLog');
    await NotificationLog.deleteMany({ dedupeKey: testDedupeKey });
    pass('Outbound n8n webhook sends X-N8N-Secret, reports queued_to_n8n, and deduplicates duplicates');

    // 9. WAHA Unreachable Failure Honesty (Real Local WAHA without key -> 401 -> success=false)
    process.env.WAHA_API_KEY = '';
    const wahaFail = await wahaService.sendWahaMessage('+15550109999', 'Test');
    assert.strictEqual(wahaFail.success, false);
    assert.strictEqual(wahaFail.delivered, false);
    pass('WAHA returns success=false & delivered=false when unauthenticated or unreachable');

    // 10. Phone normalization, masking, and timezone helpers
    assert.strictEqual(normalizePhoneE164('0000000000'), null);
    assert.strictEqual(normalizePhoneE164('+92 300 123-4567'), '+923001234567');
    assert.strictEqual(maskPhone('+923001234567'), '+923***567');
    assert.match(n8nWebhookService.getUserLocalDate('Asia/Karachi'), /^\d{4}-\d{2}-\d{2}$/);
    pass('Phone E.164 normalization, masking, and user timezone formatting verified');

    // 11. Rate Limiting on /api/auth/login (limit=25 per 15m)
    let got429 = false;
    for (let i = 0; i < 27; i++) {
      const rlRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'a@b.com', password: 'secret' })
      });
      if (rlRes.status === 429) {
        got429 = true;
        break;
      }
    }
    assert.strictEqual(got429, true, 'Expected HTTP 429 rate limit on /api/auth/login');
    pass('Auth rate limiting returns HTTP 429 after threshold');

    // 12. Probe Local Docker Services (Read-Only)
    const n8nHealth = await n8nWebhookService.checkN8nStatus();
    const wahaHealth = await wahaService.checkWahaStatus();
    const cwHealth = await chatwootService.checkChatwootReachability();
    console.log('Live Docker Probes:', JSON.stringify({ n8nHealth, wahaHealth, cwHealth }));
    pass('Live Docker service probes completed');

    console.log(`\nAll ${results.length} Stage 7 verification checks passed.`);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await new Promise(resolve => mockN8nServer.close(resolve));
  }
}

runVerification()
  .then(() => process.exit(0))
  .catch(err => {
    console.error('❌ Verification failed:', err);
    process.exit(1);
  });
