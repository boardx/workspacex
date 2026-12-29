/**
 * Short lookup label within the viewer's authorized agenda, never a credential.
 * The actual join uses the full plan/session UUID and room membership. Multiple
 * matches must be disambiguated in the agenda, not resolved by list order.
 */
export function meetingCode(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (Math.imul(31, hash) + id.charCodeAt(i)) >>> 0;
  const digits = String(100_000_000 + (hash % 900_000_000));
  return [digits.slice(0, 3), digits.slice(3, 6), digits.slice(6)].join(" ");
}
