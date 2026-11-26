import { ReminderService } from '../src/modules/reminders/reminder.service';
import {
  auth,
  createTestApp,
  inviteStaff,
  type SignedUpOrg,
  signupOrg,
  type TestApp,
} from './helpers/app';
import { createCase, createEnquiry } from './helpers/pipeline';

const API = '/api/v1';
const DAY = 86_400_000;

describe('Reminders and daily digest (e2e)', () => {
  let t: TestApp;
  let reminders: ReminderService;
  let org: SignedUpOrg;
  let other: SignedUpOrg;
  let counsellor: { token: string; userId: string };

  beforeAll(async () => {
    t = await createTestApp();
    reminders = t.app.get(ReminderService);
    org = await signupOrg(t, 'Reminder Education');
    other = await signupOrg(t, 'Quiet Consultancy');
    counsellor = await inviteStaff(t, org, 'COUNSELLOR');

    // An overdue follow-up, assigned to the counsellor.
    const enquiry = await createEnquiry(t, org, { assignedToId: counsellor.userId });
    await t.http
      .post(`${API}/enquiries/${enquiry.id}/follow-ups`)
      .set(auth(org.token))
      .send({ dueAt: new Date(Date.now() - DAY).toISOString(), note: 'Call about IELTS' })
      .expect(201);

    // A case of the counsellor's, stuck for 20 days, with a passport expiring in 10 days.
    const { caseId } = await createCase(t, org);
    await t.http
      .patch(`${API}/cases/${caseId}`)
      .set(auth(org.token))
      .send({ counsellorId: counsellor.userId })
      .expect(200);
    await t.prisma.unscoped.case.update({
      where: { id: caseId },
      data: { stageEnteredAt: new Date(Date.now() - 20 * DAY) },
    });
    const up = await t.http
      .post(`${API}/cases/${caseId}/documents/upload-url`)
      .set(auth(org.token))
      .send({
        documentType: 'PASSPORT',
        fileName: 'p.pdf',
        contentType: 'application/pdf',
        sizeBytes: 10,
      })
      .expect(201);
    const doc = await t.prisma.unscoped.document.findUniqueOrThrow({
      where: { id: up.body.document.id },
    });
    t.storage.simulateUpload(doc.fileKey, 10, 'application/pdf');
    await t.http
      .post(`${API}/documents/${doc.id}/confirm`)
      .set(auth(org.token))
      .send({ expiresOn: new Date(Date.now() + 10 * DAY).toISOString().slice(0, 10) })
      .expect(200);

    // The other organisation has only fresh data: nothing to remind.
    await createCase(t, other);
  });
  afterAll(() => t.close());

  it('creates one notification per reminder, and never duplicates on a re-scan', async () => {
    await reminders.runScan();
    const first = await t.http.get(`${API}/notifications`).set(auth(counsellor.token)).expect(200);
    const types = first.body.items.map((n: { type: string }) => n.type).sort();
    expect(types).toEqual(['CASE_STUCK', 'DOCUMENT_EXPIRING', 'FOLLOW_UP_DUE']);
    expect(first.body.unread).toBe(3);

    await reminders.runScan();
    const again = await t.http.get(`${API}/notifications`).set(auth(counsellor.token)).expect(200);
    expect(again.body.items).toHaveLength(3);
  });

  it("doesn't notify other organisations, or people with nothing due", async () => {
    const mine = await t.http.get(`${API}/notifications`).set(auth(other.token)).expect(200);
    expect(mine.body.items).toHaveLength(0);
    // The owner of the first org: the case has a counsellor, so the owner isn't notified.
    const owner = await t.http.get(`${API}/notifications`).set(auth(org.token)).expect(200);
    expect(owner.body.items).toHaveLength(0);
  });

  it('marks notifications read, only for their owner', async () => {
    const list = await t.http.get(`${API}/notifications`).set(auth(counsellor.token)).expect(200);
    const id = list.body.items[0].id;
    // Someone else "reading" it changes nothing.
    await t.http.post(`${API}/notifications/${id}/read`).set(auth(org.token)).expect(200);
    const still = await t.http.get(`${API}/notifications`).set(auth(counsellor.token)).expect(200);
    expect(still.body.unread).toBe(3);

    await t.http.post(`${API}/notifications/${id}/read`).set(auth(counsellor.token)).expect(200);
    const after = await t.http.get(`${API}/notifications`).set(auth(counsellor.token)).expect(200);
    expect(after.body.unread).toBe(2);
  });

  it('sends one digest email per person, once', async () => {
    const user = await t.prisma.unscoped.user.findUniqueOrThrow({
      where: { id: counsellor.userId },
    });
    const before = t.mail.sent.length;
    await reminders.sendDigests();
    // Other test files share this database, so look only at this organisation's people.
    const owner = await t.prisma.unscoped.user.findUniqueOrThrow({
      where: { id: org.body.user.id },
    });
    const digests = t.mail.sent
      .slice(before)
      .filter((m) => [user.email, owner.email].includes(m.to));
    expect(digests.map((m) => m.to)).toEqual([user.email]);
    // Two unread items (one was read above).
    expect(digests[0]!.subject).toContain('2 items');
    expect(digests[0]!.text).toMatch(/Passport.*expires/);
    expect(digests[0]!.text).toMatch(/for 20 days/);

    const afterFirst = t.mail.sent.length;
    await reminders.sendDigests();
    expect(t.mail.sent.slice(afterFirst).filter((m) => m.to === user.email)).toHaveLength(0);
  });
});
