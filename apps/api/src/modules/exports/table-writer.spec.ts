import ExcelJS from 'exceljs';
import { money, neutralise, paisaText, type Table, toCsv, toXlsx } from './table-writer';

const table: Table = {
  name: 'Payments',
  columns: [
    { header: 'Student', key: 'student' },
    { header: 'Amount (NPR)', key: 'amount' },
  ],
  rows: [
    { student: 'Aarati Gurung', amount: money(150050) },
    { student: '=HYPERLINK("http://evil.test")', amount: money(5) },
    { student: 'Rai, "Bikash"', amount: money(115) },
  ],
  totals: { student: 'Total', amount: money(150170) },
};

describe('export table writer', () => {
  it('formats paisa exactly, without floating point', () => {
    expect(paisaText(150050)).toBe('1500.50');
    expect(paisaText(5)).toBe('0.05');
    expect(paisaText(115)).toBe('1.15');
    expect(paisaText(-2500)).toBe('-25.00');
  });

  it('neutralises spreadsheet formulas (CSV injection)', () => {
    for (const bad of ['=1+1', '+1', '-1', '@SUM(A1)', '\tx'])
      expect(neutralise(bad)).toBe(`'${bad}`);
    expect(neutralise('Aarati')).toBe('Aarati');
  });

  it('writes RFC 4180 CSV with a BOM', () => {
    const csv = toCsv(table).toString('utf8');
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.slice(1).split('\r\n')).toEqual([
      'Student,Amount (NPR)',
      'Aarati Gurung,1500.50',
      `"'=HYPERLINK(""http://evil.test"")",0.05`,
      '"Rai, ""Bikash""",1.15',
      'Total,1501.70',
      '',
    ]);
  });

  it('writes XLSX with numeric money cells and text that is never a formula', async () => {
    const buf = await toXlsx([table], { title: 'Test', creator: 'Krama' });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const ws = wb.getWorksheet('Payments')!;
    expect(ws.getCell('B2').value).toBe(1500.5);
    expect(ws.getColumn(2).numFmt).toBe('#,##0.00');
    expect(ws.getCell('A3').value).toBe('=HYPERLINK("http://evil.test")');
    expect(ws.getCell('A3').formula).toBeUndefined();
    expect(ws.getCell('A5').font?.bold).toBe(true);
  });
});
