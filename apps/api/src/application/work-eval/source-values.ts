const refPattern = /^[a-zA-Z0-9_:@./#-]{1,180}$/u;
export const validRef = (value: string) => refPattern.test(value) && !value.split("/").includes("..");
export const error = (code: string) => ({ error: { code } });
export function instant(value: string) {
  const iso = /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/u;
  if (!iso.test(value)) return NaN;
  const date = Date.parse(value);
  const day = value.slice(0, 10);
  const midnight = Date.parse(day);
  if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0, 10) !== day) return NaN;
  return date;
}

export function isoDay(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/u.test(value) ? instant(value + "T00:00:00Z") : NaN;
}
