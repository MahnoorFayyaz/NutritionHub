/**
 * Security, Rate Limiting, and Request Validation Helpers
 */

const rateStore = new Map();

/**
 * Lightweight zero-dependency sliding-window rate limiter.
 */
const createRateLimiter = ({ windowMs = 15 * 60 * 1000, max = 60, keyPrefix = 'global', message = 'Too many requests. Please try again later.' } = {}) => {
  return (req, res, next) => {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const userPart = req.user?.id ? `:${req.user.id}` : '';
    const key = `${keyPrefix}:${ip}${userPart}`;
    const now = Date.now();

    let bucket = rateStore.get(key);
    if (!bucket || now > bucket.resetAt) {
      bucket = { count: 0, resetAt: now + windowMs };
    }

    bucket.count += 1;
    rateStore.set(key, bucket);

    // Opportunistic pruning when map grows
    if (rateStore.size > 5000) {
      for (const [k, v] of rateStore.entries()) {
        if (now > v.resetAt) rateStore.delete(k);
      }
    }

    if (bucket.count > max) {
      const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.set('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        success: false,
        message
      });
    }

    return next();
  };
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const isValidEmail = (email) => typeof email === 'string' && EMAIL_REGEX.test(email.trim()) && email.trim().length <= 254;

/**
 * Normalizes a phone number to E.164 format (+<country><number>).
 * Rejects clearly invalid numbers (<8 or >15 digits).
 */
const normalizePhoneE164 = (rawPhone) => {
  if (typeof rawPhone !== 'string') return null;
  const trimmed = rawPhone.trim();
  if (!trimmed) return null;

  const digits = trimmed.replace(/[^0-9]/g, '');
  if (digits.length < 8 || digits.length > 15) return null;
  // Reject placeholder/all-zero numbers
  if (/^0+$/.test(digits)) return null;

  return `+${digits}`;
};

const maskPhone = (phone) => {
  const normalized = normalizePhoneE164(phone || '');
  if (!normalized) return 'invalid';
  return `${normalized.slice(0, 4)}***${normalized.slice(-3)}`;
};

const isValidTimezone = (tz) => {
  if (!tz || typeof tz !== 'string') return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz.trim() });
    return true;
  } catch (e) {
    return false;
  }
};

const sanitizeText = (value, maxLen = 500) => {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
};

const parseBoundedNumber = (val, { min = 0, max = 1000000, fallback = null } = {}) => {
  if (val === undefined || val === null || val === '') return fallback;
  const num = Number(val);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return num;
};

module.exports = {
  createRateLimiter,
  isValidEmail,
  normalizePhoneE164,
  maskPhone,
  isValidTimezone,
  sanitizeText,
  parseBoundedNumber
};
