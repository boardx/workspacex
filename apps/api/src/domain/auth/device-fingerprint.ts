/**
 * Derives "device" and "login location" from transport-layer metadata -- two fields of
 * F03 / org-admin `DeviceSession`.
 *
 * ## Why these two values are not in the `login` request body
 *
 * The signed-off phase-00 `auth.operations.login.in` is `{ email, password }` and `.strict()`.
 * Adding `device` would let clients self-report an arbitrary string that gets rendered as
 * fact in "Your logged-in devices". Both values are therefore derived solely from server-
 * visible transport metadata: `User-Agent` and peer address. A client can still spoof UA,
 * but only for its own session and list; adding a contract field would allow arbitrary text.
 *
 * ## ⚠ `location` is NOT geolocation, deliberately
 *
 * The contract types it as `z.string().nullable()`, and `domain.md` only says `location`,
 * not city/country. Turning an IP into a city requires an outbound lookup — which phase-00
 * X-3 egress rules govern: local-org paths guarantee zero outbound traffic, and `usecases.md`
 * section 6 lists no geo-IP provider. Wiring one up would add an unapproved outbound dependency.
 *
 * => This only answers "which network did this login come from" using locally determinable
 *    facts: loopback / private / public IP itself. Truthful and zero-cost. Real geolocation
 *    requires an approved egress provider first.
 *
 * ## Pure functions, zero dependencies
 *
 * The `domain` layer never imports outer layers (`lint-arch-deps`). Both functions are
 * string-in, string-out so every case can be unit-tested directly without booting the app.
 */

/** Transport context for a login. Extracted by `interface` from headers/socket; passed through by `application`. */
export interface DeviceContext {
  /** Human-readable device label. Always non-empty — see `UNKNOWN_DEVICE` when unidentifiable. */
  readonly device: string;
  /** Network origin. `null` = no peer address available (not "unknown city"). */
  readonly location: string | null;
}

/**
 * ⚠ Always-non-empty fallback label.
 *
 * Never use an empty string: an empty row in the device list cannot be distinguished from
 * another empty row, leaving the user unable to tell which session to revoke (irreversible).
 */
export const UNKNOWN_DEVICE = "未知设备";

/**
 * Browser/platform detection tables. Ordered — first match wins.
 *
 * Ordering is part of the rule, not style: `Edg/` must precede `Chrome/` (Edge UAs contain
 * both), and `Chrome/` must precede `Safari/` (Chrome UAs contain both). Written as ordered
 * tables instead of chained `if`s so ordering bugs are obvious in review.
 */
const BROWSERS: readonly (readonly [RegExp, string])[] = [
  [/Edg\//, "Edge"],
  [/OPR\/|Opera/, "Opera"],
  [/Firefox\//, "Firefox"],
  [/Chrome\/|CriOS\//, "Chrome"],
  [/Safari\//, "Safari"],
];

const PLATFORMS: readonly (readonly [RegExp, string])[] = [
  [/iPhone|iPod/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/Mac OS X|Macintosh/, "macOS"],
  [/Windows/, "Windows"],
  [/Linux|X11/, "Linux"],
];

function firstMatch(ua: string, table: readonly (readonly [RegExp, string])[]): string | null {
  for (const [re, label] of table) if (re.test(ua)) return label;
  return null;
}

/**
 * Maps `User-Agent` to a label like "Chrome on macOS".
 *
 * ⚠ Deliberately omits version numbers. Including versions causes every browser auto-update
 *   on the same machine to spawn a new row in the device list, defeating its purpose.
 *
 * Returns `UNKNOWN_DEVICE` when unrecognized, never the raw UA: a raw UA string with version
 * numbers would disguise an unrecognized device as a real device name.
 */
export function describeDevice(userAgent: string | null | undefined): string {
  const ua = (userAgent ?? "").trim();
  if (ua.length === 0) return UNKNOWN_DEVICE;
  const browser = firstMatch(ua, BROWSERS);
  const platform = firstMatch(ua, PLATFORMS);
  if (browser !== null && platform !== null) return `${browser} on ${platform}`;
  if (platform !== null) return platform;
  if (browser !== null) return browser;
  return UNKNOWN_DEVICE;
}

/** IPv4 private ranges + IPv6 ULA/link-local per RFC1918 / RFC4193 / RFC4291. */
function isPrivate(ip: string): boolean {
  if (/^10\./.test(ip)) return true;
  if (/^192\.168\./.test(ip)) return true;
  if (/^172\.(1[6-9]|2[0-9]|3[01])\./.test(ip)) return true;
  // IPv6 unique local fc00::/7 and link-local fe80::/10.
  if (/^f[cd][0-9a-f]{2}:/i.test(ip)) return true;
  if (/^fe[89ab][0-9a-f]:/i.test(ip)) return true;
  return false;
}

/**
 * Maps peer IP address to a login origin label. ⚠ See file header: network origin, not geolocation.
 *
 * - Missing address -> `null` (nullable in contract to represent absence without a fake sentinel)
 * - Loopback -> local label
 * - Private network -> intranet label with IP
 * - Other -> raw address
 *
 * ⚠ `x-forwarded-for` trust decisions belong in the `interface` layer (depends on proxy hops);
 *   this function only classifies the already-selected address.
 */
export function describeLoginOrigin(ip: string | null | undefined): string | null {
  const raw = (ip ?? "").trim();
  if (raw.length === 0) return null;
  // Dual-stack Node sockets format IPv4 as `::ffff:127.0.0.1`; strip prefix so loopback isn't treated as public.
  const addr = raw.replace(/^::ffff:/i, "");
  if (addr === "127.0.0.1" || addr === "::1" || /^127\./.test(addr)) return "本机";
  if (isPrivate(addr)) return `内网 (${addr})`;
  return addr;
}
