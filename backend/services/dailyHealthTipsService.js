const TIPS = require('../data/dailyHealthTips');

const CATEGORIES = ['Nutrition', 'Hydration', 'Fitness', 'Sleep', 'Healthy Lifestyle'];

/**
 * Stable unsigned hash so the same calendar date always selects the same tip.
 * A page refresh must not roll a new random tip.
 */
const stableIndex = (seed, modulo) => {
  const size = Number(modulo) || 0;
  if (size <= 0) return 0;
  let hash = 2166136261;
  const text = String(seed);
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % size;
};

const rotate = (items, start) => {
  if (!items.length) return [];
  const offset = ((start % items.length) + items.length) % items.length;
  return items.slice(offset).concat(items.slice(0, offset));
};

const buildDailyTips = (dateKey) => {
  const key = /^\d{4}-\d{2}-\d{2}$/.test(dateKey) ? dateKey : '1970-01-01';
  const featured = TIPS[stableIndex(key, TIPS.length)];

  const byCategory = {};
  for (const category of CATEGORIES) {
    const pool = TIPS.filter((tip) => tip.category === category);
    byCategory[category] = rotate(pool, stableIndex(`${key}:${category}`, pool.length));
  }

  return {
    date: key,
    featured,
    categories: CATEGORIES,
    byCategory,
    tips: TIPS,
    selection: 'date-stable'
  };
};

module.exports = {
  CATEGORIES,
  stableIndex,
  buildDailyTips
};
