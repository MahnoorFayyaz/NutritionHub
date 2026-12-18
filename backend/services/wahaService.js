/**
 * WAHA (WhatsApp HTTP API) Client Service
 * Communicates directly with WAHA using X-Api-Key authentication.
 * Never reports simulated or unreachable calls as successful delivery.
 */

const { normalizePhoneE164 } = require('../middleware/security');

const getWahaConfig = () => ({
  apiUrl: (process.env.WAHA_API_URL || 'http://localhost:3000').replace(/\/+$/, ''),
  apiKey: process.env.WAHA_API_KEY || '',
  session: process.env.WAHA_SESSION || 'default',
  timeoutMs: Number(process.env.WAHA_TIMEOUT_MS) || 8000
});

const isWahaConfigured = () => {
  const { apiUrl, apiKey } = getWahaConfig();
  return Boolean(apiUrl && apiKey && apiKey !== 'your_waha_api_key');
};

const formatChatId = (phone) => {
  const normalized = normalizePhoneE164(phone);
  if (!normalized) return null;
  const digits = normalized.replace(/[^0-9]/g, '');
  return `${digits}@c.us`;
};

const buildHeaders = (apiKey) => {
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) {
    headers['X-Api-Key'] = apiKey;
  }
  return headers;
};

/**
 * Send a text message via WAHA /api/sendText.
 * Returns accurate delivery/request status; never fakes success.
 */
const sendWahaMessage = async (toPhone, messageText) => {
  const chatId = formatChatId(toPhone);
  if (!chatId) {
    return {
      success: false,
      delivered: false,
      error: 'Invalid recipient phone number.'
    };
  }

  if (typeof messageText !== 'string' || !messageText.trim()) {
    return {
      success: false,
      delivered: false,
      error: 'Message text is required.'
    };
  }

  const { apiUrl, apiKey, session, timeoutMs } = getWahaConfig();

  const payload = {
    chatId,
    text: messageText.trim(),
    session
  };

  try {
    const res = await fetch(`${apiUrl}/api/sendText`, {
      method: 'POST',
      headers: buildHeaders(apiKey),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs)
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      return {
        success: false,
        delivered: false,
        statusCode: res.status,
        error: data.message || `WAHA returned HTTP ${res.status}`
      };
    }

    return {
      success: true,
      delivered: true,
      mode: 'waha',
      statusCode: res.status,
      messageId: data.id || data?.key?.id || null
    };
  } catch (error) {
    return {
      success: false,
      delivered: false,
      statusCode: null,
      error: error.name === 'TimeoutError'
        ? 'WAHA request timed out.'
        : `WAHA connection error: ${error.message}`
    };
  }
};

/**
 * Check WAHA session availability without exposing API secrets.
 */
const checkWahaStatus = async () => {
  const { apiUrl, apiKey, session, timeoutMs } = getWahaConfig();
  try {
    const res = await fetch(`${apiUrl}/api/sessions`, {
      method: 'GET',
      headers: buildHeaders(apiKey),
      signal: AbortSignal.timeout(timeoutMs)
    });

    const data = await res.json().catch(() => ([]));
    if (!res.ok) {
      return {
        configured: isWahaConfigured(),
        online: true,
        authenticated: res.status !== 401 && res.status !== 403,
        statusCode: res.status,
        error: res.status === 401 ? 'WAHA API key missing or invalid.' : `HTTP ${res.status}`
      };
    }

    const sessions = Array.isArray(data) ? data : [];
    const activeSession = sessions.find(s => s.name === session);

    return {
      configured: isWahaConfigured(),
      online: true,
      authenticated: true,
      sessionName: session,
      sessionStatus: activeSession?.status || 'NOT_FOUND',
      sessionCount: sessions.length
    };
  } catch (error) {
    return {
      configured: isWahaConfigured(),
      online: false,
      authenticated: false,
      error: error.name === 'TimeoutError' ? 'WAHA status check timed out.' : error.message
    };
  }
};

module.exports = {
  sendWahaMessage,
  checkWahaStatus,
  formatChatId,
  isWahaConfigured,
  getWahaConfig
};
