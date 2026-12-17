function csvCell(raw: string | number): string {
  if (typeof raw === "number") return Number.isFinite(raw) ? `"${raw}"` : '""';
  // Spreadsheet apps can trim leading whitespace and controls before evaluating formulas.
  const value = /^[\s\p{Cc}]*[=+@\-＝＋＠－]/u.test(raw) ? "'" + raw : raw;
  return '"' + value.replaceAll('"', '""') + '"';
}

export function csvRow(values: (string | number)[]): string {
  return values.map(csvCell).join(",");
}

export function downloadSurveyFile(contents: string, format: "csv" | "markdown", name = "survey-responses") {
  const url = URL.createObjectURL(new Blob([contents], { type: `text/${format};charset=utf-8` }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${name}.${format === "csv" ? "csv" : "md"}`;
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
