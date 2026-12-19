export function localDate(date: Date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

// Anchor to the last submission, including for closed batches. Step by calendar
// date so that a change of daylight saving time cannot move the boundary.
export function recentRange(latest: number, days: number) {
  const date = new Date(latest);
  const to = localDate(date);
  date.setDate(date.getDate() - days + 1);
  return { from: localDate(date), to };
}
