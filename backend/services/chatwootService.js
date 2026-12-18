/**
 * Chatwoot Integration Service (http://localhost:3009)
 * Separates Website Inbox widget config, API Contact Synchronization,
 * and optional WAHA <-> Chatwoot API Inbox WhatsApp bridge.
 */

const crypto = require('crypto');
const Profile = require('../models/Profile');
const { isDBReady } = require('../config/db');
const { normalizePhoneE164 } = require('../middleware/security');
const { safeCompareSecret } = require('../middleware/auth');
const wahaService = require('./wahaService');

const processedWebhookIds = new Set();

const trackWebhookId = (id) => {
  if (!id) return false;
  const key = String(id);
  if (processedWebhookIds.has(key)) return true; // duplicate
  processedWebhookIds.add(key);
  if (processedWebhookIds.size > 2000) {
    const first = processedWebhookIds.values().next().value;
    processedWebhookIds.delete(first);
  }
  return false;
};

const isRealValue = (val, placeholders = []) => {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('your_')) return false;
  return !placeholders.includes(trimmed);
};

const getChatwootConfig = () => ({
  baseUrl: (process.env.CHATWOOT_BASE_URL || 'http://localhost:3009').replace(/\/+$/, ''),
  websiteToken: process.env.CHATWOOT_WEBSITE_TOKEN || '',
  identityToken: process.env.CHATWOOT_IDENTITY_TOKEN || '',
  accountId: process.env.CHATWOOT_ACCOUNT_ID || '',
  apiAccessToken: process.env.CHATWOOT_API_ACCESS_TOKEN || '',
  inboxId: process.env.CHATWOOT_INBOX_ID || '',
  whatsappInboxId: process.env.CHATWOOT_WHATSAPP_INBOX_ID || '',
  whatsappBridgeEnabled: process.env.CHATWOOT_WAHA_BRIDGE_ENABLED === 'true',
  webhookSecret: process.env.CHATWOOT_WEBHOOK_SECRET || '',
  timeoutMs: Number(process.env.CHATWOOT_TIMEOUT_MS) || 8000
});

const isWidgetConfigured = () => {
  const cfg = getChatwootConfig();
  return Boolean(cfg.baseUrl && isRealValue(cfg.websiteToken, ['your_chatwoot_website_token']));
};

const isContactSyncConfigured = () => {
  const cfg = getChatwootConfig();
  return Boolean(
    cfg.baseUrl &&
    isRealValue(cfg.accountId, ['your_chatwoot_account_id']) &&
    isRealValue(cfg.apiAccessToken, ['your_chatwoot_api_access_token'])
  );
};

const isWhatsappBridgeConfigured = () => {
  const cfg = getChatwootConfig();
  return Boolean(
    cfg.whatsappBridgeEnabled &&
    isContactSyncConfigured() &&
    isRealValue(cfg.whatsappInboxId, ['your_chatwoot_whatsapp_inbox_id']) &&
    wahaService.isWahaConfigured()
  );
};

/**
 * Safe public widget configuration for frontend (never exposes API tokens or HMAC secrets).
 */
const getPublicWidgetConfig = () => {
  const cfg = getChatwootConfig();
  if (!isWidgetConfigured()) {
    return { enabled: false };
  }
  return {
    enabled: true,
    baseUrl: cfg.baseUrl,
    websiteToken: cfg.websiteToken
  };
};

/**
 * Computes optional HMAC identifier hash for authenticated Chatwoot SDK user identification.
 */
const getAuthenticatedWidgetIdentity = ({ userId, fullName, email, phoneNumber }) => {
  const cfg = getChatwootConfig();
  if (!isWidgetConfigured()) {
    return { enabled: false };
  }

  const identifier = String(userId);
  let identifierHash = null;
  if (isRealValue(cfg.identityToken, ['your_chatwoot_identity_token'])) {
    identifierHash = crypto
      .createHmac('sha256', cfg.identityToken)
      .update(identifier)
      .digest('hex');
  }

  return {
    enabled: true,
    identifier,
    name: fullName || '',
    email: email || '',
    phoneNumber: normalizePhoneE164(phoneNumber || '') || '',
    identifierHash
  };
};

const chatwootApiFetch = async (path, options = {}) => {
  const cfg = getChatwootConfig();
  const res = await fetch(`${cfg.baseUrl}/api/v1/accounts/${cfg.accountId}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'api_access_token': cfg.apiAccessToken,
      ...(options.headers || {})
    },
    signal: AbortSignal.timeout(cfg.timeoutMs)
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
};

/**
 * Synchronize a NutritionHub user to Chatwoot contacts without creating duplicates.
 */
const syncContact = async ({ userId, fullName, email, phoneNumber }) => {
  if (!isContactSyncConfigured()) {
    return { synced: false, reason: 'Chatwoot API credentials not configured.' };
  }

  const cfg = getChatwootConfig();
  const normalizedPhone = normalizePhoneE164(phoneNumber || '');
  const profile = isDBReady() && userId ? await Profile.findOne({ userId }) : null;
  let contactId = profile?.chatwootContactId || null;

  try {
    // 1. Search by email or phone to avoid duplicate contacts
    if (!contactId && (email || normalizedPhone)) {
      const query = email || normalizedPhone;
      const searchRes = await chatwootApiFetch(`/contacts/search?q=${encodeURIComponent(query)}`);
      const matches = searchRes.ok && Array.isArray(searchRes.data?.payload) ? searchRes.data.payload : [];
      const exactMatch = matches.find(c =>
        (email && c.email && c.email.toLowerCase() === email.toLowerCase()) ||
        (normalizedPhone && c.phone_number === normalizedPhone) ||
        (userId && c.identifier === String(userId))
      );
      if (exactMatch) {
        contactId = exactMatch.id;
      }
    }

    const contactPayload = {
      name: fullName || email || 'NutritionHub User',
      ...(email ? { email } : {}),
      ...(normalizedPhone ? { phone_number: normalizedPhone } : {}),
      ...(userId ? { identifier: String(userId) } : {})
    };

    if (contactId) {
      const updateRes = await chatwootApiFetch(`/contacts/${contactId}`, {
        method: 'PUT',
        body: JSON.stringify(contactPayload)
      });
      if (!updateRes.ok) {
        return { synced: false, status: updateRes.status, reason: 'Failed to update Chatwoot contact.' };
      }
    } else {
      if (isRealValue(cfg.inboxId, ['your_chatwoot_inbox_id'])) {
        contactPayload.inbox_id = Number(cfg.inboxId);
      }
      const createRes = await chatwootApiFetch('/contacts', {
        method: 'POST',
        body: JSON.stringify(contactPayload)
      });
      if (!createRes.ok) {
        return { synced: false, status: createRes.status, reason: 'Failed to create Chatwoot contact.' };
      }
      contactId = createRes.data?.payload?.contact?.id || createRes.data?.id || null;
    }

    if (contactId && profile && profile.chatwootContactId !== contactId) {
      profile.chatwootContactId = contactId;
      await profile.save();
    }

    return { synced: true, contactId };
  } catch (error) {
    console.warn('[NutritionHub Chatwoot] Contact sync error:', error.message);
    return { synced: false, reason: error.message };
  }
};

/**
 * Verify Chatwoot webhook signature or shared secret.
 */
const verifyChatwootWebhookRequest = (req) => {
  const { webhookSecret } = getChatwootConfig();
  if (!isRealValue(webhookSecret, ['your_chatwoot_webhook_secret'])) {
    return { valid: false, statusCode: 503, reason: 'CHATWOOT_WEBHOOK_SECRET is not configured.' };
  }

  // Support explicit header secret or HMAC-SHA256 signature if provided
  const headerSecret = req.headers['x-chatwoot-webhook-secret'] || req.headers['x-webhook-secret'] || req.query.secret || '';
  if (headerSecret && safeCompareSecret(String(headerSecret), webhookSecret)) {
    return { valid: true };
  }

  const signature = req.headers['x-chatwoot-signature'];
  if (signature && req.rawBody) {
    const expectedHmac = crypto
      .createHmac('sha256', webhookSecret)
      .update(req.rawBody)
      .digest('hex');
    const provided = String(signature).replace(/^sha256=/i, '');
    if (safeCompareSecret(provided, expectedHmac)) {
      return { valid: true };
    }
  }

  return { valid: false, statusCode: 401, reason: 'Invalid Chatwoot webhook authentication.' };
};

/**
 * Handle inbound Chatwoot webhook events securely and without duplicate processing.
 */
const handleChatwootWebhook = async (payload) => {
  if (!payload || typeof payload !== 'object' || !payload.event) {
    return { processed: false, statusCode: 400, reason: 'Invalid Chatwoot webhook payload.' };
  }

  const dedupeKey = payload.id ? `cw_${payload.event}_${payload.id}` : null;
  if (dedupeKey && trackWebhookId(dedupeKey)) {
    return { processed: false, duplicate: true, event: payload.event };
  }

  const cfg = getChatwootConfig();

  // Only bridge outgoing agent replies from the dedicated WhatsApp API Inbox when enabled
  if (
    payload.event === 'message_created' &&
    payload.message_type === 'outgoing' &&
    !payload.private &&
    isWhatsappBridgeConfigured() &&
    String(payload.inbox?.id || '') === String(cfg.whatsappInboxId)
  ) {
    const phone =
      payload.conversation?.meta?.sender?.phone_number ||
      payload.sender?.phone_number ||
      '';
    const text = payload.content || '';
    if (phone && text.trim()) {
      const delivery = await wahaService.sendWahaMessage(phone, text);
      return {
        processed: true,
        event: payload.event,
        bridgedToWaha: delivery.success,
        delivered: delivery.delivered
      };
    }
  }

  return {
    processed: true,
    event: payload.event
  };
};

/**
 * Connector for WAHA inbound messages -> Chatwoot API Inbox (when bridge is explicitly enabled).
 */
const handleWahaInboundToChatwoot = async (payload) => {
  if (!isWhatsappBridgeConfigured()) {
    return { processed: false, reason: 'Chatwoot WhatsApp API inbox bridge is not configured/enabled.' };
  }

  if (!payload || payload.event !== 'message' || !payload.payload || payload.payload.fromMe) {
    return { processed: false, skipped: true, reason: 'Ignored non-incoming WAHA event.' };
  }

  const msg = payload.payload;
  const msgId = msg.id || `${msg.from}_${msg.timestamp}`;
  if (trackWebhookId(`waha_${msgId}`)) {
    return { processed: false, duplicate: true };
  }

  const rawFrom = String(msg.from || '').replace(/@c\.us$/i, '');
  const phone = normalizePhoneE164(rawFrom);
  if (!phone || !msg.body) {
    return { processed: false, skipped: true, reason: 'Missing phone or message body.' };
  }

  const cfg = getChatwootConfig();

  // Find or create contact
  const syncResult = await syncContact({
    userId: null,
    fullName: msg._data?.notifyName || 'WhatsApp User',
    email: null,
    phoneNumber: phone
  });

  if (!syncResult.synced || !syncResult.contactId) {
    return { processed: false, reason: syncResult.reason || 'Unable to sync contact.' };
  }

  // Find existing open conversation in the WhatsApp API Inbox
  const convRes = await chatwootApiFetch(`/contacts/${syncResult.contactId}/conversations`);
  const conversations = convRes.ok && Array.isArray(convRes.data?.payload) ? convRes.data.payload : [];
  let conv = conversations.find(
    c => String(c.inbox_id) === String(cfg.whatsappInboxId) && c.status !== 'resolved'
  );

  if (!conv) {
    const createConvRes = await chatwootApiFetch('/conversations', {
      method: 'POST',
      body: JSON.stringify({
        inbox_id: Number(cfg.whatsappInboxId),
        contact_id: syncResult.contactId
      })
    });
    if (!createConvRes.ok) {
      return { processed: false, reason: 'Failed to create Chatwoot conversation.' };
    }
    conv = createConvRes.data;
  }

  const msgRes = await chatwootApiFetch(`/conversations/${conv.id}/messages`, {
    method: 'POST',
    body: JSON.stringify({
      content: msg.body,
      message_type: 'incoming',
      private: false
    })
  });

  return {
    processed: msgRes.ok,
    conversationId: conv.id
  };
};

const checkChatwootReachability = async () => {
  const cfg = getChatwootConfig();
  try {
    const res = await fetch(`${cfg.baseUrl}/api`, {
      method: 'GET',
      signal: AbortSignal.timeout(cfg.timeoutMs)
    });
    return {
      online: res.ok,
      statusCode: res.status,
      widgetConfigured: isWidgetConfigured(),
      contactSyncConfigured: isContactSyncConfigured(),
      whatsappBridgeConfigured: isWhatsappBridgeConfigured()
    };
  } catch (error) {
    return {
      online: false,
      widgetConfigured: isWidgetConfigured(),
      contactSyncConfigured: isContactSyncConfigured(),
      whatsappBridgeConfigured: isWhatsappBridgeConfigured(),
      error: error.message
    };
  }
};

module.exports = {
  getChatwootConfig,
  isWidgetConfigured,
  isContactSyncConfigured,
  isWhatsappBridgeConfigured,
  getPublicWidgetConfig,
  getAuthenticatedWidgetIdentity,
  syncContact,
  verifyChatwootWebhookRequest,
  handleChatwootWebhook,
  handleWahaInboundToChatwoot,
  checkChatwootReachability
};
