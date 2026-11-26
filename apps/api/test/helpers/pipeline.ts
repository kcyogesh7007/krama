import { STARTER_AGREEMENT_TEMPLATE } from '@krama/shared';
import { auth, type SignedUpOrg, type TestApp, tokenFromMail, uniq } from './app';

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

const orgsWithRegistration = new Set<string>();
const templateByOrg = new Map<string, string>();

/** Agreements can only be sent once the organisation's MoEST registration number is set. */
export async function ensureOrgRegistration(t: TestApp, org: SignedUpOrg) {
  if (orgsWithRegistration.has(org.token)) return;
  await t.http
    .patch(`${API}/organization`)
    .set(auth(org.token))
    .send({ ministryRegistrationNumber: '1234/080' })
    .expect(200);
  orgsWithRegistration.add(org.token);
}

/** The starter template, created once per organisation. */
export async function ensureTemplate(t: TestApp, org: SignedUpOrg): Promise<string> {
  const existing = templateByOrg.get(org.token);
  if (existing) return existing;
  const res = await t.http
    .post(`${API}/agreement-templates`)
    .set(auth(org.token))
    .send(STARTER_AGREEMENT_TEMPLATE)
    .expect(201);
  templateByOrg.set(org.token, res.body.id);
  return res.body.id as string;
}

/** A DRAFT agreement on the case. Fees default to NPR 50,000 refundable + NPR 10,000 not. */
export async function draftAgreement(
  t: TestApp,
  org: SignedUpOrg,
  caseId: string,
  feeItems: { label: string; amountPaisa: number; refundable?: boolean }[] = [
    { label: 'Counselling and application service', amountPaisa: 5_000_000, refundable: true },
    { label: 'Visa documentation', amountPaisa: 1_000_000, refundable: false },
  ],
) {
  const templateId = await ensureTemplate(t, org);
  const res = await t.http
    .post(`${API}/cases/${caseId}/agreements`)
    .set(auth(org.token))
    .send({ templateId, feeItems })
    .expect(201);
  return res.body as { id: string; version: number; totalFeePaisa: number };
}

/** DRAFT -> SENT. Returns the student's link token from the email. */
export async function sendAgreement(t: TestApp, org: SignedUpOrg, agreementId: string) {
  await ensureOrgRegistration(t, org);
  const res = await t.http
    .post(`${API}/agreements/${agreementId}/send`)
    .set(auth(org.token))
    .expect(200);
  const email = res.body.case.student.email as string;
  return { body: res.body, token: tokenFromMail(t, email) };
}

/**
 * The real flow: draft from the starter template, send (PDF + email), and the student
 * acknowledges through the emailed link with their typed name.
 */
export async function acknowledgeAgreement(
  t: TestApp,
  org: SignedUpOrg,
  caseId: string,
  feeItems?: Parameters<typeof draftAgreement>[3],
) {
  const draft = await draftAgreement(t, org, caseId, feeItems);
  const { body, token } = await sendAgreement(t, org, draft.id);
  const s = body.case.student;
  await t.http
    .post(`${API}/public/agreements/acknowledge`)
    .send({
      token,
      fullName: [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' '),
      accept: true,
    })
    .expect(200);
  return draft;
}

export function transition(t: TestApp, token: string, caseId: string, to: string, note?: string) {
  return t.http.post(`${API}/cases/${caseId}/transition`).set(auth(token)).send({ to, note });
}
