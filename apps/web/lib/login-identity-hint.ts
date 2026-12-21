/**
 * Lightweight client-side cache of the authenticated user's login method
 * (email vs WeChat vs local) keyed by `userId`, so `/profile` can always
 * display the user's login email or WeChat login status cleanly.
 */

export type LoginAccountMethod = "email" | "wechat" | "local";

export interface StoredLoginAccountHint {
  readonly userId?: string;
  readonly method: LoginAccountMethod;
  readonly email: string | null;
  readonly updatedAt: string;
}

const STORAGE_KEY = "wsx.profile.loginAccount.v1";

export function recordLoginAccountHint(input: {
  readonly userId?: string;
  readonly method: LoginAccountMethod;
  readonly email?: string | null;
}): void {
  if (typeof window === "undefined") return;
  try {
    const cleanEmail = input.email?.trim() || null;
    const payload: StoredLoginAccountHint = {
      userId: input.userId,
      method: input.method,
      email: cleanEmail,
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

export function readLoginAccountHint(
  userId?: string | null,
): StoredLoginAccountHint | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredLoginAccountHint>;
    if (!parsed || typeof parsed !== "object") return null;
    if (userId && parsed.userId && parsed.userId !== userId) return null;
    const method: LoginAccountMethod =
      parsed.method === "wechat" || parsed.method === "local"
        ? parsed.method
        : "email";
    return {
      userId: parsed.userId,
      method,
      email: typeof parsed.email === "string" && parsed.email.trim() ? parsed.email.trim() : null,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
    };
  } catch {
    return null;
  }
}

export function isWechatSyntheticEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const lower = email.trim().toLowerCase();
  return lower.includes("wechat") && (lower.endsWith(".local") || lower.endsWith(".invalid") || lower.includes("@wx."));
}
