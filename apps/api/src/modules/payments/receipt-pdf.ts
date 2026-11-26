import { formatPaisa } from '@krama/shared';
import { adAndBs } from '../../infra/pdf/format';
import type { PdfDocument } from '../../infra/pdf/pdf.service';

const ONES = [
  '',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function belowHundred(n: number): string {
  if (n < 20) return ONES[n]!;
  const t = TENS[Math.floor(n / 10)]!;
  return n % 10 ? `${t}-${ONES[n % 10]}` : t;
}

function belowThousand(n: number): string {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  return [h ? `${ONES[h]} hundred` : '', rest ? belowHundred(rest) : ''].filter(Boolean).join(' ');
}

/** Nepali grouping: crore, lakh, thousand. 15000050 paisa -> "One lakh fifty thousand rupees and fifty paisa". */
export function amountInWords(paisa: number): string {
  const totalRupees = Math.floor(paisa / 100);
  let rupees = totalRupees;
  const p = paisa % 100;
  const parts: string[] = [];
  const crore = Math.floor(rupees / 1e7);
  rupees %= 1e7;
  const lakh = Math.floor(rupees / 1e5);
  rupees %= 1e5;
  const thousand = Math.floor(rupees / 1e3);
  rupees %= 1e3;
  if (crore) parts.push(`${belowThousand(crore)} crore`);
  if (lakh) parts.push(`${belowHundred(lakh)} lakh`);
  if (thousand) parts.push(`${belowHundred(thousand)} thousand`);
  if (rupees) parts.push(belowThousand(rupees));
  const unit = totalRupees === 1 ? 'rupee' : 'rupees';
  const r = parts.length ? `${parts.join(' ')} ${unit}` : 'zero rupees';
  const words = p ? `${r} and ${belowHundred(p)} paisa` : `${r} only`;
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const METHOD_LABELS: Record<string, string> = {
  BANK_TRANSFER: 'Bank transfer',
  ESEWA: 'eSewa',
  KHALTI: 'Khalti',
  FONEPAY: 'Fonepay',
  CONNECTIPS: 'connectIPS',
  CARD: 'Card',
};

export interface ReceiptPdfInput {
  org: {
    legalName: string;
    address: string;
    phone: string;
    email: string;
    panVatNumber: string;
    ministryRegistrationNumber: string | null;
  };
  branch: { name: string; address: string };
  receiptNumber: string;
  issuedAt: Date;
  receivedAt: Date;
  amountPaisa: number;
  method: string;
  referenceNumber: string;
  payerName: string | null;
  studentName: string;
  caseNumber: string;
  recordedBy: string;
  agreedTotalPaisa: number;
  receivedToDatePaisa: number;
}

const MUTED = '#6B7280';

/**
 * Deliberately titled "Payment receipt", not "Invoice": Krama does not issue IRD tax invoices.
 */
export function buildReceiptPdf(r: ReceiptPdfInput): PdfDocument {
  const row = (label: string, value: string) => [{ text: label, bold: true }, value];
  return {
    info: {
      title: `Receipt ${r.receiptNumber}`,
      author: r.org.legalName,
      creator: 'Krama',
      creationDate: r.issuedAt,
    },
    pageSize: 'A5',
    pageOrientation: 'landscape',
    pageMargins: [36, 36, 36, 36],
    content: [
      {
        columns: [
          [
            { text: r.org.legalName, fontSize: 14, bold: true },
            { text: `${r.branch.name} · ${r.branch.address}`, color: MUTED },
            { text: `${r.org.phone} · ${r.org.email}`, color: MUTED },
            {
              text: [
                `PAN/VAT ${r.org.panVatNumber}`,
                r.org.ministryRegistrationNumber
                  ? `MoEST reg. ${r.org.ministryRegistrationNumber}`
                  : '',
              ]
                .filter(Boolean)
                .join(' · '),
              color: MUTED,
            },
          ],
          [
            { text: 'PAYMENT RECEIPT', fontSize: 13, bold: true, alignment: 'right' },
            { text: r.receiptNumber, alignment: 'right', fontSize: 11 },
            { text: adAndBs(r.issuedAt), alignment: 'right', color: MUTED },
          ],
        ],
        margin: [0, 0, 0, 14],
      },
      {
        table: {
          widths: [120, '*'],
          body: [
            row(
              'Received from',
              r.payerName ? `${r.payerName} (for ${r.studentName})` : r.studentName,
            ),
            row('Case', r.caseNumber),
            row('Amount', `NPR ${formatPaisa(r.amountPaisa)}`),
            row('In words', amountInWords(r.amountPaisa)),
            row('Method', METHOD_LABELS[r.method] ?? r.method),
            row('Transaction reference', r.referenceNumber),
            row('Payment date', adAndBs(r.receivedAt)),
            row('Agreed fees', `NPR ${formatPaisa(r.agreedTotalPaisa)}`),
            row('Received to date', `NPR ${formatPaisa(r.receivedToDatePaisa)}`),
            row('Recorded by', r.recordedBy),
          ],
        },
        layout: 'lightHorizontalLines',
      },
      {
        text: 'Received by bank transfer or digital wallet. This is a payment receipt, not a tax invoice.',
        color: MUTED,
        fontSize: 8,
        margin: [0, 12, 0, 0],
      },
    ],
  };
}
