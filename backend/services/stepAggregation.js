/**
 * Pure step aggregation helpers.
 * Tracker sources that describe the same walking (Health Connect, Google Health, Fitbit)
 * are never added together. The higher daily total is the authoritative count.
 */

const SOURCE_LABELS = {
  native_step_counter: 'Android Built-in Step Counter',
  health_connect: 'Android Health Connect',
  google_health: 'Google Health API',
  fitbit: 'Fitbit Web API',
  manual: 'Manual Entry'
};

const civilDateKey = (civil) => {
  const date = civil?.date || null;
  if (!date || !date.year || !date.month || !date.day) return null;
  const month = String(date.month).padStart(2, '0');
  const day = String(date.day).padStart(2, '0');
  return `${date.year}-${month}-${day}`;
};

const readCount = (point) => {
  const raw = point?.steps?.countSum;
  if (raw === undefined || raw === null || raw === '') return 0;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.round(value);
};

/**
 * Google Health dailyRollUp already reconciles overlapping sources inside one point.
 * Multiple points are separate civil days, so they must not be summed into today.
 * If the API ever returns more than one point for the same day, keep the larger total.
 */
const selectDailyRollupSteps = (rollupPoints, dateKey) => {
  const points = Array.isArray(rollupPoints) ? rollupPoints : [];
  const matching = points.filter((point) => civilDateKey(point.civilStartTime) === dateKey);
  if (matching.length === 0) {
    return { steps: 0, matched: false };
  }
  const steps = matching.reduce((max, point) => Math.max(max, readCount(point)), 0);
  return { steps, matched: true };
};

/**
 * Incoming tracker readings can only raise that source's total for the day.
 * A later partial or empty read must not wipe a higher count already stored.
 * Manual replace still lets the user set an exact total. Manual add accumulates.
 */
const mergeSourceSteps = (existingSteps, incomingSteps, { isManual = false, manualMode = 'replace' } = {}) => {
  const existing = Math.max(0, Math.round(Number(existingSteps) || 0));
  const incoming = Math.max(0, Math.round(Number(incomingSteps) || 0));
  if (isManual && manualMode === 'add') return existing + incoming;
  if (isManual) return incoming;
  return Math.max(existing, incoming);
};

const chooseAuthoritativeActivity = (sourceRecords) => {
  const records = Array.isArray(sourceRecords) ? sourceRecords : [];
  const trackerRecords = records.filter((record) => record.source !== 'manual');
  const manualRecord = records.find((record) => record.source === 'manual');

  let steps = 0;
  let source = 'Manual Log';

  if (trackerRecords.length > 0) {
    const best = trackerRecords.reduce((current, record) => (
      (Number(record.steps) || 0) > (Number(current.steps) || 0) ? record : current
    ));
    steps = Math.max(0, Math.round(Number(best.steps) || 0));
    source = SOURCE_LABELS[best.source] || best.source;
    if (manualRecord && (Number(manualRecord.steps) || 0) > steps) {
      steps = Math.max(0, Math.round(Number(manualRecord.steps) || 0));
      source = 'Manual Entry';
    }
  } else if (manualRecord) {
    steps = Math.max(0, Math.round(Number(manualRecord.steps) || 0));
    source = 'Manual Entry';
  }

  return { steps, source };
};

module.exports = {
  SOURCE_LABELS,
  selectDailyRollupSteps,
  mergeSourceSteps,
  chooseAuthoritativeActivity
};


