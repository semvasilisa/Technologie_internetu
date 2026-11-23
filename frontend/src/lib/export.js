// Eksport danych do CSV (otwiera się poprawnie w polskim Excelu: BOM + średnik + przecinek dziesiętny).

function cell(value) {
  if (value === null || value === undefined) return '';
  let s;
  if (typeof value === 'number') s = Number.isInteger(value) ? String(value) : String(value).replace('.', ',');
  else if (value instanceof Date) s = value.toISOString();
  else if (typeof value === 'object') s = JSON.stringify(value);
  else s = String(value);
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// columns: [{ key, label, csv?: (row) => wartość }]
export function toCSV(rows, columns) {
  const header = columns.map((c) => cell(c.label)).join(';');
  const lines = rows.map((r) => columns.map((c) => cell(c.csv ? c.csv(r) : r[c.key])).join(';'));
  return `﻿${[header, ...lines].join('\r\n')}`;
}

export function downloadCSV(filename, rows, columns) {
  const blob = new Blob([toCSV(rows, columns)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function stampedName(prefix) {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${prefix}_${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
}

export function printPage() {
  window.print();
}
