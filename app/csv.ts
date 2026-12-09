// Use a BOM and semicolons so German spreadsheet programs open the file directly.
export function csvDownload(rows: ReadonlyArray<ReadonlyArray<string | number>>) {
  const csv = rows.map(row => row.map(value => {
    const field = String(value);
    return /[";\r\n]/.test(field) ? `"${field.replaceAll('"', '""')}"` : field;
  }).join(";")).join("\r\n");
  return "data:text/csv;charset=utf-8," + encodeURIComponent("\uFEFF" + csv + "\r\n");
}
