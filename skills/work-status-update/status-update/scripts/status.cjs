'use strict';

const day = 86_400_000;

function dateValue(date) {
  const value = Date.parse(date + 'T00:00:00Z');
  if (!Number.isFinite(value) || new Date(value).toISOString().slice(0, 10) !== date) {
    throw new Error('INVALID_CALENDAR_DATE');
  }
  return value;
}

function workingDaysBetween(start, end, holidays) {
  const span = Math.max(0, (end - start) / day);
  if (span > 3660) throw new Error('DATE_RANGE_TOO_LARGE');
  let days = 0;
  for (let date = start + day; date <= end; date += day) {
    const weekday = new Date(date).getUTCDay();
    if (weekday !== 0 && weekday !== 6 && !holidays.has(date)) days++;
  }
  return days;
}

function statusUpdate({ syntheticOnly, asOf, toleranceWorkingDays, holidays, item }) {
  if (syntheticOnly !== true) throw new Error('SYNTHETIC_INPUT_REQUIRED');
  const date = dateValue(asOf);
  const holidayDates = new Set(holidays.map(dateValue));
  const dueDate = item.state === 'snapshot' && item.dueAt !== null ? dateValue(item.dueAt) : null;
  const result = (ruleId, status, reason = null, lateWorkingDays = null) => ({
    itemId: item.id, status, ruleId, reason,
    evidenceRef: item.state === 'snapshot' ? item.evidenceRef : null,
    lateWorkingDays,
  });

  if (item.state === 'proposal') return result('SR-A0', 'unknown', 'not-materialized');
  if (item.state === 'no-evidence') return result('SR-A1', 'unknown', item.stale ? 'stale-evidence' : 'no-evidence');
  if (item.status === 'done') {
    return item.findings.includes('closure-unverified') ? result('SR-A2', 'yellow') : result('SR-A3', 'green');
  }
  if (dueDate === null) return result('SR-A4', 'needs-human-judgment', 'no-due-date');
  const pastDue = date > dueDate;
  if (pastDue && toleranceWorkingDays === null) {
    return result('SR-A5', 'needs-human-judgment', 'tolerance-not-configured');
  }
  const late = workingDaysBetween(dueDate, date, holidayDates);
  if (late > (toleranceWorkingDays ?? 0)) return result('SR-A6', 'red', null, late);
  if (pastDue || item.needsOwner || item.findings.some(finding => finding === 'stale' || finding === 'waiting-too-long')) {
    return result('SR-A7', 'yellow', null, late);
  }
  return result('SR-A8', 'green', null, late);
}

module.exports = { statusUpdate };
