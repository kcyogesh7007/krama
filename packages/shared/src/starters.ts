import type { AgreementTemplateInput, ChecklistTemplateInput } from './schemas/compliance.js';

/**
 * Starting points the UI offers when an organisation has no templates yet.
 * They are examples, not legal advice: each consultancy should have its lawyer review the
 * wording against the July 2026 rules before using it.
 */
export const STARTER_AGREEMENT_TEMPLATE: AgreementTemplateInput = {
  name: 'Standard service agreement',
  body: `# Parties

This agreement is made on {{agreement.date}} ({{agreement.dateBs}} BS) between {{org.legalName}}, a consultancy registered in Nepal (company registration no. {{org.companyRegistrationNumber}}, PAN/VAT {{org.panVatNumber}}, Ministry of Education registration no. {{org.ministryRegistrationNumber}}), of {{org.address}} ("the Consultancy"), and {{student.fullName}} of {{student.address}} ("the Student").

# Services

The Consultancy will provide education counselling and application support for study in {{case.destination}} for the {{case.intake}} intake ({{case.studyLevel}}). Services include course and institution selection, application preparation and submission, guidance on admission requirements, and visa documentation support.

The Consultancy does not guarantee admission, scholarships or a visa. Those decisions are made by institutions and governments.

# Student responsibilities

The Student will provide true, complete and genuine documents and information, and will tell the Consultancy promptly about any change. Submitting false documents ends this agreement without refund of fees for work already done.

# Fees and payment

The fees for these services are listed in the fee schedule of this agreement (total NPR {{agreement.totalFee}}). All payments are made by bank transfer or approved digital wallet. The Consultancy does not accept cash, and issues a receipt for every payment.

# Complaints

The Student may raise a complaint with the Consultancy at any time. Complaints are recorded and answered in writing. The Student may also contact the Ministry of Education, Science and Technology.

# Agreement

Case {{case.number}}, agreement version {{agreement.version}}. By acknowledging this agreement, the Student confirms they have read and understood it, including the fee schedule, admission conditions, scholarship provisions and refund policy.`,
  defaultRefundPolicy: `Fees are refunded as follows when the Student withdraws or the service cannot be provided:
- Before any application is submitted: full refund of refundable fees.
- After an application is submitted but before an offer: 50% of refundable fees.
- After an offer is received: no refund of service fees.
- If a visa is refused, the visa support fee is refunded in full.
Non-refundable items in the fee schedule are not refunded. Refunds are paid by bank transfer within 30 days of approval.`,
  defaultAdmissionConditions:
    'Admission depends on the institution’s academic and English-language requirements, available places, and the genuineness of the documents provided. Conditional offers must be met by the deadlines the institution sets.',
  defaultScholarshipTerms:
    'Scholarships are awarded by institutions at their discretion. The Consultancy will tell the Student about scholarships they may be eligible for and help with applications, but does not promise any award or amount.',
};

const item = (
  documentType: string,
  label: string,
  opts: { requiresExpiry?: boolean; required?: boolean } = {},
) => ({
  documentType,
  label,
  required: opts.required ?? true,
  requiresExpiry: opts.requiresExpiry ?? false,
  requestFromStudent: true,
});

const COMMON = [
  item('PASSPORT', 'Passport (photo page)', { requiresExpiry: true }),
  item('PHOTO', 'Passport-size photo'),
  item('SEE_CERTIFICATE', 'SEE/SLC certificate and marksheet'),
  item('PLUS_TWO_TRANSCRIPT', '+2 transcript and certificate'),
  item('BACHELOR_TRANSCRIPT', "Bachelor's transcript and certificate", { required: false }),
  item('CHARACTER_CERTIFICATE', 'Character certificate'),
];

const FINANCIAL = [
  item('BANK_BALANCE_CERTIFICATE', 'Bank balance certificate', { requiresExpiry: true }),
  item('SPONSOR_INCOME', 'Sponsor income source documents'),
  item('RELATIONSHIP_CERTIFICATE', 'Relationship verification certificate'),
  item('TAX_CLEARANCE', 'Tax clearance certificate', { required: false }),
];

export const STARTER_CHECKLISTS: ChecklistTemplateInput[] = [
  {
    destinationCountry: 'AU',
    name: 'Australia student visa',
    items: [
      ...COMMON,
      item('ENGLISH_TEST', 'IELTS/PTE result', { requiresExpiry: true }),
      item('SOP', 'Genuine student statement / SOP'),
      ...FINANCIAL,
      item('OFFER_LETTER', 'Offer letter'),
      item('COE', 'Confirmation of enrolment (CoE)'),
      item('MEDICAL', 'Health examination', { requiresExpiry: true }),
      item('NOC', 'No objection certificate (MoEST)'),
    ],
  },
  {
    destinationCountry: 'JP',
    name: 'Japan language school',
    items: [
      ...COMMON,
      item('JAPANESE_TEST', 'JLPT/NAT certificate'),
      item('SOP', 'Reason for study'),
      ...FINANCIAL,
      item('NOC', 'No objection certificate (MoEST)'),
    ],
  },
  {
    destinationCountry: 'GB',
    name: 'UK student visa',
    items: [
      ...COMMON,
      item('ENGLISH_TEST', 'IELTS UKVI/PTE result', { requiresExpiry: true }),
      item('SOP', 'Statement of purpose'),
      item('BANK_STATEMENT', 'Bank statement (28-day rule)', { requiresExpiry: true }),
      item('SPONSOR_INCOME', 'Sponsor income source documents'),
      item('OFFER_LETTER', 'Unconditional offer / CAS'),
      item('MEDICAL', 'TB test certificate', { requiresExpiry: true }),
      item('NOC', 'No objection certificate (MoEST)'),
    ],
  },
  {
    destinationCountry: 'CA',
    name: 'Canada study permit',
    items: [
      ...COMMON,
      item('ENGLISH_TEST', 'IELTS/PTE result', { requiresExpiry: true }),
      item('SOP', 'Study plan / SOP'),
      ...FINANCIAL,
      item('OFFER_LETTER', 'Letter of acceptance'),
      item('MEDICAL', 'Medical examination', { requiresExpiry: true }),
      item('POLICE_REPORT', 'Police clearance report', { requiresExpiry: true }),
      item('NOC', 'No objection certificate (MoEST)'),
    ],
  },
];
