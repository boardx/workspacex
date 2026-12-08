import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const dayMs = 86_400_000;

function dateMs(value) {
  const parsed = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? Date.parse(value)
    : NaN;
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== value) {
    throw new TypeError("Dates must be valid YYYY-MM-DD calendar dates.");
  }
  return parsed;
}

function days(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw new TypeError("Lead periods must be non-negative integers.");
  return value;
}

function dateKey(value) {
  return new Date(value).toISOString().slice(0, 10);
}

export function renewalDeadline({ endDate, asOf, noticePeriodDays, autoRenew, jurisdiction, leadDays, reminderMissed = false }) {
  const end = dateMs(endDate);
  const now = dateMs(asOf);
  if (autoRenew !== true && autoRenew !== false && autoRenew !== null) {
    throw new TypeError("autoRenew must be true, false, or null.");
  }
  const notice = noticePeriodDays === null ? null : end - days(noticePeriodDays) * dayMs;
  const procurementDays = jurisdiction === "CN" ? leadDays?.procurementCN ?? 45 : leadDays?.procurementUS ?? 30;
  const procurement = end - days(procurementDays) * dayMs;

  let action = procurement;
  let actionByBasis = "procurement-lead";
  if (autoRenew !== false) {
    if (notice === null) {
      action = end - 90 * dayMs;
      actionByBasis = "fallback-90d";
    } else {
      const noticeLead = notice - days(leadDays?.internal ?? 30) * dayMs;
      action = reminderMissed ? Math.min(procurement, noticeLead) : noticeLead;
      actionByBasis = reminderMissed ? "autorenew-unreliable-earliest" : "notice-period";
    }
  }

  return { noticeDeadline: notice === null ? null : dateKey(notice),
    actionBy: dateKey(action), actionByBasis, daysToActionBy: (action - now) / dayMs };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const input = JSON.parse(readFileSync(0, "utf8"));
  process.stdout.write(JSON.stringify(renewalDeadline(input)) + "\n");
}
