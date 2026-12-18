/**
 * Lightweight checks for date-stable tips and multi-source step rules.
 * No database or network required.
 */
const assert = require('assert');
const { buildDailyTips, stableIndex } = require('../backend/services/dailyHealthTipsService');
const {
  selectDailyRollupSteps,
  mergeSourceSteps,
  chooseAuthoritativeActivity
} = require('../backend/services/stepAggregation');

const dateA = '2026-12-17';
const dateB = '2026-12-18';

const first = buildDailyTips(dateA);
const second = buildDailyTips(dateA);
assert.strictEqual(first.featured.id, second.featured.id, 'same date must keep the same featured tip');
assert.strictEqual(JSON.stringify(first.byCategory), JSON.stringify(second.byCategory));
assert.ok(first.categories.length === 5);
assert.ok(first.tips.length >= 15);
for (const category of first.categories) {
  assert.ok(first.byCategory[category].length >= 3, `${category} needs several tips`);
  for (const tip of first.byCategory[category]) {
    assert.strictEqual(tip.category, category);
    assert.ok(tip.title && tip.body && tip.body.length > 40);
  }
}

const otherDay = buildDailyTips(dateB);
assert.notStrictEqual(
  stableIndex(dateA, 997),
  stableIndex(dateB, 997),
  'nearby dates should not hash to the same slot'
);
assert.ok(otherDay.featured.id);

const rollup = selectDailyRollupSteps([
  { civilStartTime: { date: { year: 2026, month: 12, day: 16 } }, steps: { countSum: '4000' } },
  { civilStartTime: { date: { year: 2026, month: 12, day: 17 } }, steps: { countSum: '6230' } },
  { civilStartTime: { date: { year: 2026, month: 12, day: 17 } }, steps: { countSum: '6100' } }
], dateA);
assert.strictEqual(rollup.matched, true);
assert.strictEqual(rollup.steps, 6230, 'same-day rollup points use the larger total, not a sum');

const missingToday = selectDailyRollupSteps([
  { civilStartTime: { date: { year: 2026, month: 12, day: 16 } }, steps: { countSum: '9000' } }
], dateA);
assert.strictEqual(missingToday.matched, false);
assert.strictEqual(missingToday.steps, 0, 'another day must not be written as today');

const omitted = selectDailyRollupSteps([
  { civilStartTime: { date: { year: 2026, month: 12, day: 17 } } }
], dateA);
assert.strictEqual(omitted.matched, true);
assert.strictEqual(omitted.steps, 0);

assert.strictEqual(mergeSourceSteps(8000, 1200, { isManual: false }), 8000);
assert.strictEqual(mergeSourceSteps(8000, 8600, { isManual: false }), 8600);
assert.strictEqual(mergeSourceSteps(8000, 1000, { isManual: true, manualMode: 'replace' }), 1000);
assert.strictEqual(mergeSourceSteps(8000, 500, { isManual: true, manualMode: 'add' }), 8500);

const deduped = chooseAuthoritativeActivity([
  { source: 'health_connect', steps: 7000 },
  { source: 'google_health', steps: 7200 },
  { source: 'fitbit', steps: 6900 }
]);
assert.strictEqual(deduped.steps, 7200, 'overlapping trackers must not be summed');
assert.strictEqual(deduped.source, 'Google Health API');

const manualWins = chooseAuthoritativeActivity([
  { source: 'health_connect', steps: 4000 },
  { source: 'manual', steps: 9500 }
]);
assert.strictEqual(manualWins.steps, 9500);
assert.strictEqual(manualWins.source, 'Manual Entry');

const trackerWins = chooseAuthoritativeActivity([
  { source: 'health_connect', steps: 9000 },
  { source: 'manual', steps: 2000 }
]);
assert.strictEqual(trackerWins.steps, 9000);

console.log('healthTipsAndSteps.test.js passed');
