const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || (
  process.env.NODE_ENV === 'production' ? '' : 'nutritionhub-dev-jwt-secret-change-in-env'
);

const OBJECT_ID_REGEX = /^[a-f\d]{24}$/i;

/**
 * Constant-time string comparison to protect shared secrets against timing attacks.
 */
const safeCompareSecret = (provided, expected) => {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
};

/**
 * Strict JWT authentication middleware.
 * Rejects missing, malformed, expired, or non-ObjectId tokens with HTTP 401.
 */
const authMiddleware = (req, res, next) => {
  if (!JWT_SECRET) {
    return res.status(500).json({
      success: false,
      message: 'Authentication secret is not configured on the server.'
    });
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      success: false,
      message: 'Authentication required. Missing Bearer token.'
    });
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json({
      success: false,
      message: 'Authentication required. Empty token.'
    });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (!decoded || !decoded.id || !OBJECT_ID_REGEX.test(String(decoded.id))) {
      return res.status(401).json({
        success: false,
        message: 'Invalid token payload.'
      });
    }

    req.user = {
      id: String(decoded.id),
      email: decoded.email || ''
    };
    return next();
  } catch (err) {
    return res.status(401).json({
      success: false,
      message: err.name === 'TokenExpiredError'
        ? 'Session expired. Please sign in again.'
        : 'Invalid authentication token.'
    });
  }
};

/**
 * Shared-secret authentication middleware for internal n8n endpoints (/api/n8n/*).
 * Fails closed if N8N_API_KEY / N8N_WEBHOOK_SECRET is not configured.
 */
const n8nAuthMiddleware = (req, res, next) => {
  const expectedKey = process.env.N8N_API_KEY || process.env.N8N_WEBHOOK_SECRET || '';
  if (!expectedKey || expectedKey === 'your_n8n_security_token') {
    return res.status(503).json({
      success: false,
      message: 'n8n API authentication secret is not configured.'
    });
  }

  const headerKey =
    req.headers['x-n8n-api-key'] ||
    req.headers['x-n8n-secret'] ||
    (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')
      ? req.headers.authorization.slice(7).trim()
      : '');

  if (!safeCompareSecret(String(headerKey || ''), expectedKey)) {
    return res.status(401).json({
      success: false,
      message: 'Unauthorized n8n request.'
    });
  }

  return next();
};

module.exports = {
  authMiddleware,
  n8nAuthMiddleware,
  safeCompareSecret,
  JWT_SECRET,
  OBJECT_ID_REGEX
};
