/**
 * Single source of truth for Project Brain Dark Navy A1 visual theme constants.
 *
 * Centralizes the deep starfield backdrop, right sidebar surface, cyan-purple wireframe accents,
 * and sticky-note dark ink tokens so JSX elements reference semantic theme tokens cleanly.
 */
export const BRAIN_THEME = {
  canvasNavy: "#090D1B",
  toolbarNavy: "#0E1426",
  timelineNavy: "#0D1324",
  sidebarNavy: "#11172A",
  trackDark: "#1E293B",
  inkDark: "#0F172A",
  white: "#FFFFFF",
  textPrimary: "#F8FAFC",
  textSecondary: "#E2E8F0",
  textBody: "#CBD5E1",
  textMuted: "#94A3B8",
  cyan: "#78F1DC",
  mint: "#A0F3E2",
  amber: "#FFE58D",
  purple: "#C4B4FF",
  coral: "#FFB9A4",
  danger: "#FF7A90",
  dangerSoft: "#FECDD3",
  blue: "#9ACEFF",
  pink: "#F6BBE0",
  warnBg: "#FEF3C7",
  warnInk: "#92400E",
  errBg: "#FEE2E2",
  errInk: "#991B1B",
} as const;
