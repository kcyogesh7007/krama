import { auth, type SignedUpOrg, type TestApp, uniq } from './app';

const API = '/api/v1';

let phoneCounter = 0;
/** A Nepali mobile number (98XXXXXXXX) that's unique within the test run. */
export function uniquePhone(): string {
  phoneCounter += 1;
  return `98${String((Date.now() * 10 + phoneCounter) % 1e8).padStart(8, '0')}`;
}

export async function createEnquiry(
  t: TestApp,
  org: SignedUpOrg,
  overrides: Record<string, unknown> = {},
) {
  const res = await t.http
    .post(`${API}/enquiries`)
    .set(auth(org.token))
    .send({
      fullName: 'Aarati Kumari Gurung',
      phone: uniquePhone(),
      email: `${uniq('aarati')}@example.test`,
      source: 'WALK_IN',
      interestedCountries: ['AU'],
      ...overrides,
    })
    .expect(201);
  return res.body as { id: string; phone: string; email: string };
}

/** Enquiry -> student + case (COUNSELLING). Returns the ids. */
export async function createCase(t: TestApp, org: SignedUpOrg) {
  const enquiry = await createEnquiry(t, org);
  const res = await t.http
    .post(`${API}/enquiries/${enquiry.id}/convert`)
    .set(auth(org.token))
    .send({ case: { destinationCountry: 'AU', intakeYear: 2027, intakeMonth: 2 } })
    .expect(201);
  return res.body as { caseId: string; studentId: string; caseNumber: string };
}

/**
 * Inserts an ACKNOWLEDGED agreement directly in the database.
 * The real flow (generate, send, student acknowledges) arrives in Phase 3; the gate only
 * cares that an acknowledged agreement exists.
 */
export async function acknowledgeAgreement(t: TestApp, organizationId: string, caseId: string) {
  const db = t.prisma.unscoped;
  const template = await db.agreementTemplate.create({
    data: {
      organizationId,
      key: uniq('tpl'),
      version: 1,
      name: 'Standard',
      body: 'Agreement body',
      defaultRefundPolicy: 'Refund policy',
      defaultAdmissionConditions: 'Admission conditions',
      defaultScholarshipTerms: 'Scholarship terms',
    },
  });
  const version = (await db.agreement.count({ where: { caseId } })) + 1;
  return db.agreement.create({
    data: {
      organizationId,
      caseId,
      templateId: template.id,
      version,
      status: 'ACKNOWLEDGED',
      totalFeePaisa: 5_000_000,
      refundPolicy: 'Refund policy',
      admissionConditions: 'Admission conditions',
      scholarshipTerms: 'Scholarship terms',
      orgSnapshot: {},
      sentAt: new Date(),
      acknowledgedAt: new Date(),
      acknowledgementMethod: 'PORTAL',
    },
  });
}

export function transition(t: TestApp, token: string, caseId: string, to: string, note?: string) {
  return t.http.post(`${API}/cases/${caseId}/transition`).set(auth(token)).send({ to, note });
}
