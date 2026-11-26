import { type AgreementBlock, formatPaisa } from '@krama/shared';
import { adAndBs } from '../../infra/pdf/format';
import type { PdfDocument } from '../../infra/pdf/pdf.service';

/** Organisation details frozen into the agreement when it is sent. */
export interface OrgSnapshot {
  name: string;
  legalName: string;
  companyRegistrationNumber: string;
  panVatNumber: string;
  isVatRegistered: boolean;
  ministryRegistrationNumber: string | null;
  ministryRegisteredOn: string | null;
  address: string;
  phone: string;
  email: string;
  website: string | null;
  branch: { name: string; address: string; phone: string | null };
}

export interface AgreementPdfInput {
  org: OrgSnapshot;
  caseNumber: string;
  version: number;
  sentAt: Date;
  student: { fullName: string; phone: string; email: string | null; address: string | null };
  blocks: AgreementBlock[];
  feeItems: { label: string; amountPaisa: number; refundable: boolean }[];
  totalFeePaisa: number;
  admissionConditions: string;
  scholarshipTerms: string;
  refundPolicy: string;
}

const INK = '#111827';
const MUTED = '#6B7280';
const BORDER = '#E5E7EB';

const section = (title: string) => ({ text: title, style: 'h2', margin: [0, 14, 0, 6] });
const paragraphs = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => ({ text: p, margin: [0, 0, 0, 6] }));

/**
 * The legally required content is laid out as fixed sections (registration details, fees,
 * admission conditions, scholarship provisions, refund policy), so no template can leave it out.
 */
export function buildAgreementPdf(a: AgreementPdfInput): PdfDocument {
  const reg = [
    `Company reg. no. ${a.org.companyRegistrationNumber}`,
    `PAN/VAT ${a.org.panVatNumber}`,
    a.org.ministryRegistrationNumber ? `MoEST reg. no. ${a.org.ministryRegistrationNumber}` : null,
  ].filter(Boolean);

  return {
    info: {
      title: `Service agreement ${a.caseNumber} v${a.version}`,
      author: a.org.legalName,
      creator: 'Krama',
      creationDate: a.sentAt,
    },
    pageMargins: [48, 56, 48, 56],
    footer: (page: number, pages: number) => ({
      columns: [
        { text: `${a.caseNumber} · version ${a.version}`, color: MUTED },
        { text: `Page ${page} of ${pages}`, alignment: 'right', color: MUTED },
      ],
      margin: [48, 16, 48, 0],
      fontSize: 8,
    }),
    styles: {
      h1: { fontSize: 16, bold: true, color: INK },
      h2: { fontSize: 11, bold: true, color: INK },
      muted: { color: MUTED },
      th: { bold: true, color: INK },
    },
    content: [
      { text: a.org.legalName, style: 'h1' },
      { text: [a.org.address, a.org.phone, a.org.email].join(' · '), style: 'muted' },
      { text: reg.join(' · '), style: 'muted', margin: [0, 0, 0, 16] },

      { text: 'STUDENT SERVICE AGREEMENT', fontSize: 13, bold: true, alignment: 'center' },
      {
        text: `Case ${a.caseNumber} · Version ${a.version} · ${adAndBs(a.sentAt)}`,
        alignment: 'center',
        style: 'muted',
        margin: [0, 2, 0, 12],
      },

      {
        table: {
          widths: ['auto', '*'],
          body: [
            [{ text: 'Student', style: 'th' }, a.student.fullName],
            [{ text: 'Phone', style: 'th' }, a.student.phone],
            [{ text: 'Email', style: 'th' }, a.student.email ?? '—'],
            [{ text: 'Address', style: 'th' }, a.student.address ?? '—'],
            [{ text: 'Branch', style: 'th' }, `${a.org.branch.name}, ${a.org.branch.address}`],
          ],
        },
        layout: 'lightHorizontalLines',
        margin: [0, 0, 0, 8],
      },

      ...a.blocks.map((b) =>
        b.kind === 'heading' ? section(b.text) : { text: b.text, margin: [0, 0, 0, 6] },
      ),

      section('Fee schedule'),
      {
        table: {
          headerRows: 1,
          widths: ['*', 'auto', 'auto'],
          body: [
            [
              { text: 'Item', style: 'th' },
              { text: 'Refundable', style: 'th' },
              { text: 'Amount (NPR)', style: 'th', alignment: 'right' },
            ],
            ...a.feeItems.map((f) => [
              f.label,
              f.refundable ? 'Yes' : 'No',
              { text: formatPaisa(f.amountPaisa), alignment: 'right' },
            ]),
            [
              { text: 'Total', bold: true },
              '',
              { text: formatPaisa(a.totalFeePaisa), bold: true, alignment: 'right' },
            ],
          ],
        },
        layout: {
          hLineColor: () => BORDER,
          vLineWidth: () => 0,
        },
      },
      {
        text: 'Payments are accepted by bank transfer or digital wallet only. No cash is accepted. A receipt is issued for every payment.',
        style: 'muted',
        margin: [0, 6, 0, 0],
      },

      section('Admission conditions'),
      ...paragraphs(a.admissionConditions),
      section('Scholarship provisions'),
      ...paragraphs(a.scholarshipTerms),
      section('Refund policy'),
      ...paragraphs(a.refundPolicy),

      section('Acknowledgement'),
      {
        text: `By acknowledging this agreement, ${a.student.fullName} confirms they have read and understood it, including the fee schedule, admission conditions, scholarship provisions and refund policy. The acknowledgement is recorded with the date, time and a fingerprint (SHA-256) of this document.`,
      },
    ],
  };
}
