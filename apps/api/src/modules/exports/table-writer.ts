import ExcelJS from 'exceljs';

/** A money cell: kept as integer paisa until the very last moment. */
export interface Money {
  paisa: number;
}
export type Cell = string | number | null | Money;

export interface Column {
  header: string;
  key: string;
  width?: number;
}

export interface Table {
  /** Sheet name in XLSX (max 31 chars). */
  name: string;
  columns: Column[];
  rows: Record<string, Cell>[];
  /** Optional last row, shown in bold. */
  totals?: Record<string, Cell>;
}

export const money = (paisa: number): Money => ({ paisa });
const isMoney = (c: Cell): c is Money => typeof c === 'object' && c !== null && 'paisa' in c;

/** 150050 -> "1500.50", with string maths (never paisa / 100 for text). */
export function paisaText(paisa: number): string {
  const sign = paisa < 0 ? '-' : '';
  const abs = Math.abs(paisa);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/**
 * Spreadsheet apps run cells that start with = + - @ (or a tab/CR) as formulas, so a student
 * named "=HYPERLINK(...)" could attack whoever opens the export. Prefix those with an apostrophe.
 */
export function neutralise(text: string): string {
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

function csvField(c: Cell): string {
  if (c === null || c === undefined) return '';
  const text = isMoney(c) ? paisaText(c.paisa) : typeof c === 'number' ? String(c) : neutralise(c);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** RFC 4180 CSV with a UTF-8 BOM so Excel shows Nepali names correctly. */
export function toCsv(table: Table): Buffer {
  const lines = [
    table.columns.map((c) => csvField(c.header)).join(','),
    ...[...table.rows, ...(table.totals ? [table.totals] : [])].map((row) =>
      table.columns.map((c) => csvField(row[c.key] ?? null)).join(','),
    ),
  ];
  return Buffer.from(`\uFEFF${lines.join('\r\n')}\r\n`, 'utf8');
}

export async function toXlsx(
  tables: Table[],
  meta: { title: string; creator: string },
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = meta.creator;
  wb.title = meta.title;
  wb.created = new Date();
  for (const table of tables) {
    const ws = wb.addWorksheet(table.name.slice(0, 31), {
      views: [{ state: 'frozen', ySplit: 1 }],
    });
    ws.columns = table.columns.map((c) => ({ header: c.header, key: c.key, width: c.width ?? 16 }));
    ws.getRow(1).font = { bold: true };
    const moneyKeys = new Set<string>();
    const add = (row: Record<string, Cell>) => {
      const values: Record<string, string | number | null> = {};
      for (const c of table.columns) {
        const v = row[c.key] ?? null;
        if (isMoney(v)) {
          moneyKeys.add(c.key);
          // Rupees as a number so totals work in Excel; display is fixed to 2 decimals.
          values[c.key] = v.paisa / 100;
        } else {
          // exceljs writes strings as text (never formulas), so no neutralising needed here.
          values[c.key] = v;
        }
      }
      return ws.addRow(values);
    };
    for (const row of table.rows) add(row);
    if (table.totals) add(table.totals).font = { bold: true };
    for (const key of moneyKeys) ws.getColumn(key).numFmt = '#,##0.00';
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
