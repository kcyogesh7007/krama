import {
  auth,
  createTestApp,
  type SignedUpOrg,
  signupOrg,
  type TestApp,
  tokenFromMail,
  uniq,
} from './helpers/app';
import {
  acknowledgeAgreement,
  createCase,
  createEnquiry,
  transition,
  uniquePhone,
} from './helpers/pipeline';

const API = '/api/v1';

describe('Pipeline: enquiries, students, cases (e2e)', () => {
  let t: TestApp;
  let org: SignedUpOrg;
  const orgId = () => org.body.user.organization.id;

  beforeAll(async () => {
    t = await createTestApp();
    org = await signupOrg(t, 'Everest Consultancy');
  });
  afterAll(() => t.close());

  describe('enquiries', () => {
    it('creates an enquiry with a normalised phone and a follow-up', async () => {
      const res = await t.http
        .post(`${API}/enquiries`)
        .set(auth(org.token))
        .send({
          fullName: 'Bikash Rai',
          phone: '984-1234567',
          source: 'FACEBOOK',
          interestedCountries: ['JP'],
          nextFollowUpAt: new Date(Date.now() - 60_000).toISOString(),
        })
        .expect(201);
      expect(res.body).toMatchObject({
        phone: '+9779841234567',
        status: 'FOLLOW_UP',
        branchId: org.branchId,
      });

      const overdue = await t.http
        .get(`${API}/enquiries?overdue=true`)
        .set(auth(org.token))
        .expect(200);
      expect(overdue.body.items.map((e: { id: string }) => e.id)).toContain(res.body.id);
    });

    it('completes follow-ups and keeps the next follow-up date in sync', async () => {
      const enquiry = await createEnquiry(t, org);
      const due = new Date(Date.now() + 86_400_000).toISOString();
      const fu = await t.http
        .post(`${API}/enquiries/${enquiry.id}/follow-ups`)
        .set(auth(org.token))
        .send({ dueAt: due, note: 'Call about IELTS' })
        .expect(201);

      let detail = await t.http
        .get(`${API}/enquiries/${enquiry.id}`)
        .set(auth(org.token))
        .expect(200);
      expect(detail.body).toMatchObject({ status: 'FOLLOW_UP', nextFollowUpAt: due });

      await t.http
        .post(`${API}/enquiries/${enquiry.id}/follow-ups/${fu.body.id}/complete`)
        .set(auth(org.token))
        .send({ outcome: 'Booked counselling' })
        .expect(200);
      detail = await t.http.get(`${API}/enquiries/${enquiry.id}`).set(auth(org.token)).expect(200);
      expect(detail.body.nextFollowUpAt).toBeNull();
      expect(detail.body.followUps[0].outcome).toBe('Booked counselling');
    });

    it('requires a reason to mark an enquiry lost', async () => {
      const enquiry = await createEnquiry(t, org);
      const res = await t.http
        .patch(`${API}/enquiries/${enquiry.id}`)
        .set(auth(org.token))
        .send({ status: 'LOST' })
        .expect(400);
      expect(res.body.details[0].field).toBe('lostReason');
    });

    it('converts an enquiry into a student and a case at COUNSELLING', async () => {
      const enquiry = await createEnquiry(t, org, { fullName: 'Sushma Kumari Thapa' });
      const res = await t.http
        .post(`${API}/enquiries/${enquiry.id}/convert`)
        .set(auth(org.token))
        .send({
          case: {
            destinationCountry: 'AU',
            intakeYear: 2027,
            intakeMonth: 7,
            studyLevel: 'MASTER',
          },
        })
        .expect(201);
      expect(res.body.caseNumber).toMatch(/^C-\d{5}$/);

      const kase = await t.http
        .get(`${API}/cases/${res.body.caseId}`)
        .set(auth(org.token))
        .expect(200);
      expect(kase.body).toMatchObject({
        stage: 'COUNSELLING',
        destinationCountry: 'AU',
        student: {
          firstName: 'Sushma',
          middleName: 'Kumari',
          lastName: 'Thapa',
          phone: enquiry.phone,
        },
      });
      expect(kase.body.stageEvents).toEqual([
        expect.objectContaining({
          fromStage: null,
          toStage: 'COUNSELLING',
          note: 'Converted from enquiry',
        }),
      ]);

      const after = await t.http
        .get(`${API}/enquiries/${enquiry.id}`)
        .set(auth(org.token))
        .expect(200);
      expect(after.body).toMatchObject({
        status: 'CONVERTED',
        convertedCase: { id: res.body.caseId },
      });

      // Converted enquiries are read-only.
      const again = await t.http
        .post(`${API}/enquiries/${enquiry.id}/convert`)
        .set(auth(org.token))
        .send({ case: { destinationCountry: 'AU', intakeYear: 2027, intakeMonth: 7 } })
        .expect(409);
      expect(again.body.code).toBe('ENQUIRY_CONVERTED');
    });

    it('numbers cases sequentially per organisation', async () => {
      const a = await createCase(t, org);
      const b = await createCase(t, org);
      const n = (c: string) => Number(c.slice(2));
      expect(n(b.caseNumber)).toBe(n(a.caseNumber) + 1);
    });

    it('detects a returning student and links instead of duplicating', async () => {
      const first = await createCase(t, org);
      const student = await t.http
        .get(`${API}/students/${first.studentId}`)
        .set(auth(org.token))
        .expect(200);

      const returning = await createEnquiry(t, org, { phone: student.body.phone, email: null });
      const clash = await t.http
        .post(`${API}/enquiries/${returning.id}/convert`)
        .set(auth(org.token))
        .send({ case: { destinationCountry: 'GB', intakeYear: 2028, intakeMonth: 9 } })
        .expect(409);
      expect(clash.body).toMatchObject({
        code: 'STUDENT_EXISTS',
        meta: { studentId: first.studentId },
      });

      const linked = await t.http
        .post(`${API}/enquiries/${returning.id}/convert`)
        .set(auth(org.token))
        .send({
          existingStudentId: first.studentId,
          case: { destinationCountry: 'GB', intakeYear: 2028, intakeMonth: 9 },
        })
        .expect(201);
      expect(linked.body.studentId).toBe(first.studentId);
      const after = await t.http
        .get(`${API}/students/${first.studentId}`)
        .set(auth(org.token))
        .expect(200);
      expect(after.body.cases).toHaveLength(2);
    });
  });

  describe('students', () => {
    it('rejects a duplicate phone within the organisation', async () => {
      const phone = uniquePhone();
      const body = { firstName: 'Ram', lastName: 'Shrestha', phone };
      await t.http.post(`${API}/students`).set(auth(org.token)).send(body).expect(201);
      const res = await t.http.post(`${API}/students`).set(auth(org.token)).send(body).expect(409);
      expect(res.body.code).toBe('STUDENT_EXISTS');
    });

    it('allows the same phone in a different organisation', async () => {
      const other = await signupOrg(t, 'Other Org');
      const phone = uniquePhone();
      await t.http
        .post(`${API}/students`)
        .set(auth(org.token))
        .send({ firstName: 'A', lastName: 'B', phone })
        .expect(201);
      await t.http
        .post(`${API}/students`)
        .set(auth(other.token))
        .send({ firstName: 'A', lastName: 'B', phone })
        .expect(201);
    });

    it('searches by name and phone', async () => {
      await t.http
        .post(`${API}/students`)
        .set(auth(org.token))
        .send({ firstName: 'Prabin', lastName: 'Zzyzxsearch', phone: uniquePhone() })
        .expect(201);
      const res = await t.http
        .get(`${API}/students?q=zzyzxsearch`)
        .set(auth(org.token))
        .expect(200);
      expect(res.body).toMatchObject({ total: 1, items: [{ firstName: 'Prabin' }] });
    });
  });

  describe('stage transitions and the agreement gate', () => {
    it('walks the full pipeline once the agreement is acknowledged', async () => {
      const { caseId } = await createCase(t, org);
      await transition(t, org.token, caseId, 'AGREEMENT').expect(200);

      const blocked = await transition(t, org.token, caseId, 'APPLICATION').expect(409);
      expect(blocked.body).toMatchObject({
        code: 'AGREEMENT_NOT_ACKNOWLEDGED',
        message: 'Agreement not acknowledged',
      });

      // The stepper gets the same answer before anyone clicks.
      const before = await t.http.get(`${API}/cases/${caseId}`).set(auth(org.token)).expect(200);
      expect(before.body.transitions.options).toContainEqual(
        expect.objectContaining({
          to: 'APPLICATION',
          allowed: false,
          blockedBy: 'AGREEMENT_NOT_ACKNOWLEDGED',
        }),
      );

      await acknowledgeAgreement(t, org, caseId);
      for (const stage of [
        'APPLICATION',
        'OFFER',
        'PAYMENT',
        'VISA_LODGED',
        'DECISION',
        'DEPARTED',
        'CLOSED_WON',
      ]) {
        await transition(t, org.token, caseId, stage).expect(200);
      }

      const done = await t.http.get(`${API}/cases/${caseId}`).set(auth(org.token)).expect(200);
      expect(done.body.stage).toBe('CLOSED_WON');
      expect(done.body.stageEvents.map((e: { toStage: string }) => e.toStage)).toEqual([
        'CLOSED_WON',
        'DEPARTED',
        'DECISION',
        'VISA_LODGED',
        'PAYMENT',
        'OFFER',
        'APPLICATION',
        'AGREEMENT',
        'COUNSELLING',
      ]);
    });

    it('blocks moving forward again after the agreement is voided', async () => {
      const { caseId } = await createCase(t, org);
      await transition(t, org.token, caseId, 'AGREEMENT').expect(200);
      const agreement = await acknowledgeAgreement(t, org, caseId);
      await transition(t, org.token, caseId, 'APPLICATION').expect(200);

      await t.http
        .post(`${API}/agreements/${agreement.id}/void`)
        .set(auth(org.token))
        .send({ reason: 'Fees renegotiated' })
        .expect(200);
      const res = await transition(t, org.token, caseId, 'OFFER').expect(409);
      expect(res.body.code).toBe('AGREEMENT_NOT_ACKNOWLEDGED');
    });

    it('refuses to skip stages', async () => {
      const { caseId } = await createCase(t, org);
      const res = await transition(t, org.token, caseId, 'APPLICATION').expect(409);
      expect(res.body.code).toBe('TRANSITION_NOT_ALLOWED');
    });

    it('lets the owner move backwards with a note', async () => {
      const { caseId } = await createCase(t, org);
      await transition(t, org.token, caseId, 'AGREEMENT').expect(200);
      const noNote = await transition(t, org.token, caseId, 'COUNSELLING').expect(400);
      expect(noNote.body.code).toBe('NOTE_REQUIRED');
      await transition(
        t,
        org.token,
        caseId,
        'COUNSELLING',
        'Student wants to change course',
      ).expect(200);
    });

    it('closes as lost from any open stage, even without an agreement', async () => {
      const { caseId } = await createCase(t, org);
      await transition(t, org.token, caseId, 'CLOSED_LOST', 'Chose another consultancy').expect(
        200,
      );
      const reopen = await transition(t, org.token, caseId, 'APPLICATION', 'Came back').expect(409);
      expect(reopen.body.code).toBe('AGREEMENT_NOT_ACKNOWLEDGED');
      await transition(t, org.token, caseId, 'COUNSELLING', 'Came back').expect(200);
    });

    it('records the stage change in the audit log', async () => {
      const { caseId } = await createCase(t, org);
      await transition(t, org.token, caseId, 'AGREEMENT').expect(200);
      const logs = await t.prisma.unscoped.auditLog.findMany({
        where: { entityId: caseId, action: 'case.update' },
      });
      expect(logs.some((l) => (l.after as { stage?: string }).stage === 'AGREEMENT')).toBe(true);
    });

    it('cannot change the stage through PATCH', async () => {
      const { caseId } = await createCase(t, org);
      await t.http
        .patch(`${API}/cases/${caseId}`)
        .set(auth(org.token))
        .send({ stage: 'DEPARTED' })
        .expect(200);
      const res = await t.http.get(`${API}/cases/${caseId}`).set(auth(org.token)).expect(200);
      expect(res.body.stage).toBe('COUNSELLING');
    });

    it('lists cases with filters', async () => {
      const { caseId } = await createCase(t, org);
      await transition(t, org.token, caseId, 'AGREEMENT').expect(200);
      const res = await t.http
        .get(`${API}/cases?stage=AGREEMENT&destination=AU`)
        .set(auth(org.token))
        .expect(200);
      expect(res.body.items.map((c: { id: string }) => c.id)).toContain(caseId);
      expect(res.body.items.every((c: { stage: string }) => c.stage === 'AGREEMENT')).toBe(true);
    });
  });

  describe('counsellors', () => {
    let counsellor: { token: string; userId: string };

    beforeAll(async () => {
      const email = `${uniq('counsellor')}@example.test`;
      await t.http
        .post(`${API}/invites`)
        .set(auth(org.token))
        .send({ email, role: 'COUNSELLOR', branchId: org.branchId })
        .expect(201);
      const res = await t.http
        .post(`${API}/auth/accept-invite`)
        .send({
          token: tokenFromMail(t, email),
          name: 'Nabin Karki',
          password: 'counsellor password',
        })
        .expect(201);
      counsellor = { token: res.body.accessToken, userId: res.body.user.id };
    });

    it('can move their own case forward but not backward', async () => {
      const enquiry = await createEnquiry(t, org);
      const conv = await t.http
        .post(`${API}/enquiries/${enquiry.id}/convert`)
        .set(auth(counsellor.token))
        .send({ case: { destinationCountry: 'JP', intakeYear: 2027, intakeMonth: 4 } })
        .expect(201);
      const kase = await t.http
        .get(`${API}/cases/${conv.body.caseId}`)
        .set(auth(counsellor.token))
        .expect(200);
      expect(kase.body.counsellor.id).toBe(counsellor.userId);

      await transition(t, counsellor.token, conv.body.caseId, 'AGREEMENT').expect(200);
      const back = await transition(
        t,
        counsellor.token,
        conv.body.caseId,
        'COUNSELLING',
        'oops',
      ).expect(403);
      expect(back.body.code).toBe('PERMISSION_REQUIRED');
    });

    it("cannot move someone else's case", async () => {
      const { caseId } = await createCase(t, org); // owner-created, unassigned
      const res = await transition(t, counsellor.token, caseId, 'AGREEMENT').expect(403);
      expect(res.body.code).toBe('NOT_YOUR_CASE');
    });
  });

  describe('database safety nets', () => {
    it('refuses to edit an acknowledged agreement, but allows voiding it', async () => {
      const { caseId } = await createCase(t, org);
      const agreement = await acknowledgeAgreement(t, org, caseId);
      await expect(
        t.prisma.unscoped.agreement.update({
          where: { id: agreement.id },
          data: { totalFeePaisa: 1 },
        }),
      ).rejects.toThrow(/immutable/);
      await t.prisma.unscoped.agreement.update({
        where: { id: agreement.id },
        data: { status: 'VOID', voidedAt: new Date(), voidReason: 'test' },
      });
    });

    it('allows only one live agreement per case', async () => {
      const { caseId } = await createCase(t, org);
      const agreement = await acknowledgeAgreement(t, org, caseId);
      const first = await t.prisma.unscoped.agreement.findUniqueOrThrow({
        where: { id: agreement.id },
      });
      // Straight to the database, bypassing the service's own check.
      await expect(
        t.prisma.unscoped.agreement.create({
          data: {
            organizationId: first.organizationId,
            caseId,
            templateId: first.templateId,
            version: 2,
            totalFeePaisa: 0,
            refundPolicy: 'x',
            admissionConditions: 'x',
            scholarshipTerms: 'x',
            orgSnapshot: {},
          },
        }),
      ).rejects.toThrow();
    });

    it('keeps stage history append-only', async () => {
      const { caseId } = await createCase(t, org);
      await expect(
        t.prisma.unscoped.caseStageEvent.updateMany({
          where: { caseId },
          data: { note: 'rewritten' },
        }),
      ).rejects.toThrow(/append-only/);
    });
  });

  describe('public enquiry form', () => {
    const slug = () => org.body.user.organization.slug;

    it('shows the organisation name and branches only', async () => {
      const res = await t.http.get(`${API}/public/forms/${slug()}`).expect(200);
      expect(res.body).toEqual({
        organizationName: 'Everest Consultancy',
        branches: [{ id: org.branchId, name: 'Putalisadak' }],
      });
    });

    it('creates an enquiry from the website', async () => {
      const phone = uniquePhone();
      await t.http
        .post(`${API}/public/forms/${slug()}/enquiries`)
        .send({ fullName: 'Website Visitor', phone, interestedCountries: ['CA'] })
        .expect(201);
      const list = await t.http
        .get(`${API}/enquiries?source=PUBLIC_FORM`)
        .set(auth(org.token))
        .expect(200);
      expect(list.body.items.some((e: { phone: string }) => e.phone === `+977${phone}`)).toBe(true);
    });

    it('pretends to accept bot submissions but stores nothing', async () => {
      const before = await t.prisma.unscoped.enquiry.count({ where: { organizationId: orgId() } });
      await t.http
        .post(`${API}/public/forms/${slug()}/enquiries`)
        .send({ fullName: 'Bot', phone: uniquePhone(), website: 'http://spam.example' })
        .expect(201);
      expect(await t.prisma.unscoped.enquiry.count({ where: { organizationId: orgId() } })).toBe(
        before,
      );
    });

    it('404s for unknown or disabled forms', async () => {
      await t.http.get(`${API}/public/forms/no-such-org`).expect(404);
      await t.http
        .patch(`${API}/organization`)
        .set(auth(org.token))
        .send({ publicEnquiryFormEnabled: false })
        .expect(200);
      await t.http.get(`${API}/public/forms/${slug()}`).expect(404);
      await t.http
        .patch(`${API}/organization`)
        .set(auth(org.token))
        .send({ publicEnquiryFormEnabled: true })
        .expect(200);
    });
  });
});
