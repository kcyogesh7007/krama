import { PdfService } from '../../infra/pdf/pdf.service';
import { amountInWords, buildReceiptPdf } from './receipt-pdf';

describe('amountInWords', () => {
  it.each([
    [0, 'Zero rupees only'],
    [100, 'One rupee only'],
    [5, 'Zero rupees and five paisa'],
    [2500, 'Twenty-five rupees only'],
    [150050, 'One thousand five hundred rupees and fifty paisa'],
    [15000000, 'One lakh fifty thousand rupees only'],
    [
      1234567890,
      'One crore twenty-three lakh forty-five thousand six hundred seventy-eight rupees and ninety paisa',
    ],
  ])('%i paisa -> %s', (paisa, words) => {
    expect(amountInWords(paisa)).toBe(words);
  });
});

describe('receipt PDF', () => {
  it('renders a real PDF with the receipt details', async () => {
    const { buffer, sha256 } = await new PdfService().render(
      buildReceiptPdf({
        org: {
          legalName: 'Himal Education Pvt. Ltd.',
          address: 'Putalisadak, Kathmandu',
          phone: '01-4412345',
          email: 'info@himal.test',
          panVatNumber: '601234567',
          ministryRegistrationNumber: '1234/080',
        },
        branch: { name: 'Putalisadak', address: 'Putalisadak, Kathmandu' },
        receiptNumber: 'KTM-2083/84-000001',
        issuedAt: new Date('2026-11-26T05:00:00Z'),
        receivedAt: new Date('2026-11-25T05:00:00Z'),
        amountPaisa: 2_500_000,
        method: 'ESEWA',
        referenceNumber: '0012ABC',
        payerName: null,
        studentName: 'Aarati Gurung',
        caseNumber: 'C-00001',
        recordedBy: 'Sita Sharma',
        agreedTotalPaisa: 5_000_000,
        receivedToDatePaisa: 2_500_000,
      }),
    );
    expect(buffer.subarray(0, 5).toString()).toBe('%PDF-');
    expect(sha256).toMatch(/^[0-9a-f]{64}$/);
  });
});
