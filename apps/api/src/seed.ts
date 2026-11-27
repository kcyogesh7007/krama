/**
 * Demo data: a realistic consultancy, created through the real services (state machine, agreement
 * PDFs, idempotent payments, document uploads), so every rule and trigger applies.
 *
 *   pnpm db:seed        (needs `docker compose up -d` and migrations)
 *
 * Runs once: if the demo organisation exists it does nothing. All names are fictional.
 * Development only; refuses to run when NODE_ENV=production.
 */
import './seed-env';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import * as shared from '@krama/shared';
import * as argon2 from 'argon2';
import { AppModule } from './app.module';
import { requestContext } from './infra/context/request-context';
import { PdfService } from './infra/pdf/pdf.service';
import { PrismaService } from './infra/prisma/prisma.service';
import { StorageService } from './infra/storage/storage.service';
import { AgreementAcknowledgementService } from './modules/agreements/agreement-acknowledgement.service';
import { AgreementTemplatesService } from './modules/agreements/agreement-templates.service';
import { AgreementsService } from './modules/agreements/agreements.service';
import { AuthService } from './modules/auth/auth.service';
import { CaseStateMachineService } from './modules/cases/case-state-machine.service';
import { ComplaintsService } from './modules/complaints/complaints.service';
import { ChecklistsService } from './modules/documents/checklists.service';
import { DocumentsService } from './modules/documents/documents.service';
import { EnquiriesService } from './modules/enquiries/enquiries.service';
import { PaymentsService } from './modules/payments/payments.service';
import { RefundsService } from './modules/payments/refunds.service';
import { ReminderService } from './modules/reminders/reminder.service';

export const DEMO_PASSWORD = 'krama-demo-2026';
const DOMAIN = 'himalayan-pathways.example';
const DAY = 86_400_000;

type Stage =
  | 'COUNSELLING'
  | 'AGREEMENT'
  | 'APPLICATION'
  | 'OFFER'
  | 'PAYMENT'
  | 'VISA_LODGED'
  | 'DECISION'
  | 'DEPARTED';
const PIPELINE: Stage[] = [
  'COUNSELLING',
  'AGREEMENT',
  'APPLICATION',
  'OFFER',
  'PAYMENT',
  'VISA_LODGED',
  'DECISION',
  'DEPARTED',
];

interface DemoCase {
  name: string;
  phone: string;
  email: string | null;
  dest: 'AU' | 'JP' | 'GB' | 'CA';
  intake: [number, number];
  level: 'BACHELOR' | 'MASTER' | 'LANGUAGE' | 'DIPLOMA';
  branch: 'KTM' | 'LTP';
  counsellor: 0 | 1 | 2;
  /** How far the case has got. */
  stage: Stage;
  end?: 'VISA_REFUSED' | 'CLOSED_LOST';
  /** Percent of agreed fees paid. */
  paid?: number;
  daysAgo: number;
}

const CASES: DemoCase[] = [
  {
    name: 'Aarati Gurung',
    phone: '9841000101',
    email: 'aarati.gurung@mail.example',
    dest: 'AU',
    intake: [2027, 2],
    level: 'BACHELOR',
    branch: 'KTM',
    counsellor: 0,
    stage: 'DEPARTED',
    paid: 100,
    daysAgo: 120,
  },
  {
    name: 'Bikash Rai',
    phone: '9841000102',
    email: 'bikash.rai@mail.example',
    dest: 'JP',
    intake: [2027, 4],
    level: 'LANGUAGE',
    branch: 'KTM',
    counsellor: 1,
    stage: 'VISA_LODGED',
    paid: 100,
    daysAgo: 95,
  },
  {
    name: 'Sunita Tamang',
    phone: '9841000103',
    email: 'sunita.tamang@mail.example',
    dest: 'GB',
    intake: [2027, 1],
    level: 'MASTER',
    branch: 'KTM',
    counsellor: 0,
    stage: 'OFFER',
    paid: 50,
    daysAgo: 80,
  },
  {
    name: 'Prakash Shrestha',
    phone: '9841000104',
    email: 'prakash.shrestha@mail.example',
    dest: 'CA',
    intake: [2027, 9],
    level: 'DIPLOMA',
    branch: 'LTP',
    counsellor: 2,
    stage: 'APPLICATION',
    paid: 50,
    daysAgo: 60,
  },
  {
    name: 'Manisha Thapa',
    phone: '9841000105',
    email: 'manisha.thapa@mail.example',
    dest: 'AU',
    intake: [2027, 7],
    level: 'MASTER',
    branch: 'KTM',
    counsellor: 1,
    stage: 'AGREEMENT',
    daysAgo: 30,
  },
  {
    name: 'Rojan Maharjan',
    phone: '9841000106',
    email: 'rojan.maharjan@mail.example',
    dest: 'JP',
    intake: [2027, 10],
    level: 'LANGUAGE',
    branch: 'LTP',
    counsellor: 2,
    stage: 'COUNSELLING',
    daysAgo: 25,
  },
  {
    name: 'Anisha Karki',
    phone: '9841000107',
    email: 'anisha.karki@mail.example',
    dest: 'AU',
    intake: [2027, 2],
    level: 'BACHELOR',
    branch: 'KTM',
    counsellor: 0,
    stage: 'DECISION',
    end: 'VISA_REFUSED',
    paid: 100,
    daysAgo: 110,
  },
  {
    name: 'Sagar Adhikari',
    phone: '9841000108',
    email: null,
    dest: 'GB',
    intake: [2027, 9],
    level: 'MASTER',
    branch: 'KTM',
    counsellor: 1,
    stage: 'COUNSELLING',
    end: 'CLOSED_LOST',
    daysAgo: 70,
  },
  {
    name: 'Pooja Magar',
    phone: '9841000109',
    email: 'pooja.magar@mail.example',
    dest: 'CA',
    intake: [2028, 1],
    level: 'BACHELOR',
    branch: 'LTP',
    counsellor: 2,
    stage: 'PAYMENT',
    paid: 100,
    daysAgo: 75,
  },
  {
    name: 'Nabin Basnet',
    phone: '9841000110',
    email: 'nabin.basnet@mail.example',
    dest: 'AU',
    intake: [2027, 7],
    level: 'DIPLOMA',
    branch: 'KTM',
    counsellor: 0,
    stage: 'COUNSELLING',
    daysAgo: 21,
  },
];

const ENQUIRIES = [
  {
    fullName: 'Kritika Bhandari',
    phone: '9851000201',
    source: 'FACEBOOK',
    interestedCountries: ['AU'],
    daysAgo: 6,
    followUpInDays: -2,
  },
  {
    fullName: 'Dipesh Lama',
    phone: '9851000202',
    source: 'WALK_IN',
    interestedCountries: ['JP'],
    daysAgo: 3,
    followUpInDays: 0,
  },
  {
    fullName: 'Samjhana Poudel',
    phone: '9851000203',
    source: 'PUBLIC_FORM',
    interestedCountries: ['GB', 'CA'],
    daysAgo: 2,
    followUpInDays: 2,
  },
  {
    fullName: 'Ujjwal KC',
    phone: '9851000204',
    source: 'EDUCATION_FAIR',
    interestedCountries: ['CA'],
    daysAgo: 9,
    followUpInDays: 1,
  },
  {
    fullName: 'Rachana Dahal',
    phone: '9851000205',
    source: 'TIKTOK',
    interestedCountries: ['AU'],
    daysAgo: 1,
    followUpInDays: null,
  },
] as const;

async function main() {
  if (process.env.NODE_ENV === 'production')
    throw new Error('The demo seed never runs in production');

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const get = <T>(cls: abstract new (...args: never[]) => T) => app.get<T>(cls, { strict: false });
  const prisma = get(PrismaService);

  const ownerEmail = `sita@${DOMAIN}`;
  if (await prisma.unscoped.user.findUnique({ where: { email: ownerEmail } })) {
    console.log(`Demo data already exists. Sign in as ${ownerEmail} / ${DEMO_PASSWORD}`);
    await app.close();
    return;
  }

  // 1. The consultancy, its head office and the owner (through real signup).
  const signup = await get(AuthService).signup(
    {
      organization: {
        name: 'Himalayan Pathways',
        legalName: 'Himalayan Pathways Education Consultancy Pvt. Ltd.',
        companyRegistrationNumber: '214587/076/077',
        panVatNumber: '609876543',
        address: 'Putalisadak, Kathmandu 44600',
        phone: '+977 1 4412233',
        email: `info@${DOMAIN}`,
      },
      branch: { name: 'Putalisadak', code: 'KTM', address: 'Putalisadak, Kathmandu' },
      owner: { name: 'Sita Sharma', email: ownerEmail, password: DEMO_PASSWORD },
    },
    { userAgent: 'krama-seed' },
  );
  const orgId = signup.response.user.organization.id;
  const owner = {
    userId: signup.response.user.id,
    organizationId: orgId,
    role: 'OWNER' as const,
    branchId: null,
  };
  type Actor = {
    userId: string;
    organizationId: string;
    role: 'OWNER' | 'BRANCH_MANAGER' | 'COUNSELLOR' | 'DOC_OFFICER' | 'ACCOUNTANT';
    branchId: string | null;
  };
  const as = <T>(actor: Actor, fn: () => Promise<T>) =>
    requestContext.run({ actorType: 'USER', requestId: 'seed', ...actor }, fn);
  const db = prisma.db;

  // 2. Registration details, a second branch, and the team.
  const { ktm, ltp, staff } = await as(owner, async () => {
    await db.organization.update({
      where: { id: orgId },
      data: {
        ministryRegistrationNumber: '1287/2076',
        ministryRegisteredOn: new Date('2019-08-12'),
        ministryPermitExpiresOn: new Date('2028-08-11'),
        website: 'https://himalayan-pathways.example',
      },
    });
    const ktm = await db.branch.findFirstOrThrow({ where: { code: 'KTM' } });
    const ltp = await db.branch.create({
      data: {
        organizationId: orgId,
        name: 'Pulchowk, Lalitpur',
        code: 'LTP',
        address: 'Pulchowk, Lalitpur',
        phone: '+977 1 5521100',
      },
    });
    const hash = await argon2.hash(DEMO_PASSWORD);
    const user = (name: string, email: string, role: Actor['role'], branchId: string | null) =>
      db.user.create({
        data: {
          organizationId: orgId,
          name,
          email: `${email}@${DOMAIN}`,
          role,
          branchId,
          passwordHash: hash,
        },
      });
    const staff = {
      manager: await user('Ramesh Khadka', 'ramesh', 'BRANCH_MANAGER', ktm.id),
      counsellors: [
        await user('Nisha Shrestha', 'nisha', 'COUNSELLOR', ktm.id),
        await user('Kiran Thapa', 'kiran', 'COUNSELLOR', ktm.id),
        await user('Anil Maharjan', 'anil', 'COUNSELLOR', ltp.id),
      ],
      docOfficer: await user('Gita Rai', 'gita', 'DOC_OFFICER', ktm.id),
      accountant: await user('Hari Bhattarai', 'hari', 'ACCOUNTANT', null),
    };
    return { ktm, ltp, staff };
  });
  const actorOf = (u: { id: string; role: Actor['role']; branchId: string | null }): Actor => ({
    userId: u.id,
    organizationId: orgId,
    role: u.role,
    branchId: u.branchId,
  });
  const accountant = actorOf(staff.accountant);
  const docOfficer = actorOf(staff.docOfficer);

  // 3. Templates and checklists from the starters.
  const { templateId, checklists } = await as(owner, async () => {
    const tpl = await get(AgreementTemplatesService).create(
      shared.agreementTemplateSchema.parse(shared.STARTER_AGREEMENT_TEMPLATE),
    );
    const checklists: Record<string, string> = {};
    for (const c of shared.STARTER_CHECKLISTS) {
      const created = await get(ChecklistsService).create(shared.checklistTemplateSchema.parse(c));
      checklists[c.destinationCountry] = created.id;
    }
    return { templateId: tpl.id, checklists };
  });

  const samplePdf = (
    await get(PdfService).render({ content: ['Sample scanned document (demo data)'] })
  ).buffer;
  const backdate = (days: number) => new Date(Date.now() - days * DAY);

  // 4. Cases, from enquiry to wherever they've got.
  for (const [i, d] of CASES.entries()) {
    const counsellorUser = staff.counsellors[d.counsellor]!;
    const counsellor = actorOf(counsellorUser);
    const branch = d.branch === 'KTM' ? ktm : ltp;
    const [first, ...rest] = d.name.split(' ');

    const { caseId, studentId } = await as(counsellor, async () => {
      const enquiry = await get(EnquiriesService).create(
        counsellor,
        shared.createEnquirySchema.parse({
          fullName: d.name,
          phone: d.phone,
          email: d.email ?? undefined,
          source: (['WALK_IN', 'FACEBOOK', 'REFERRAL', 'PUBLIC_FORM'] as const)[i % 4],
          interestedCountries: [d.dest],
          interestedLevel: d.level,
          intakeYear: d.intake[0],
          intakeMonth: d.intake[1],
          branchId: branch.id,
          assignedToId: counsellorUser.id,
        }),
      );
      return get(EnquiriesService).convert(
        counsellor,
        enquiry.id,
        shared.convertEnquirySchema.parse({
          student: { firstName: first, lastName: rest.join(' '), email: d.email ?? undefined },
          case: {
            destinationCountry: d.dest,
            intakeYear: d.intake[0],
            intakeMonth: d.intake[1],
            studyLevel: d.level,
            counsellorId: counsellorUser.id,
          },
        }),
      ) as Promise<{ caseId: string; studentId: string }>;
    });
    // Spread the demo over the last few months (dashboard charts need history). Unscoped on
    // purpose: these are timestamps only, and rewriting them shouldn't create audit entries.
    await prisma.unscoped.case.update({
      where: { id: caseId },
      data: { createdAt: backdate(d.daysAgo) },
    });
    await prisma.unscoped.enquiry.updateMany({
      where: { convertedStudentId: studentId },
      data: { createdAt: backdate(d.daysAgo + 3) },
    });

    const target = PIPELINE.indexOf(d.stage);
    const move = (to: string, note: string | null = null) =>
      as(counsellor, () =>
        get(CaseStateMachineService).transition(counsellor, caseId, to as never, note),
      );

    // Documents for this destination. The documentation officer works in Putalisadak; the owner
    // handles Lalitpur's.
    const docs = d.branch === 'KTM' ? docOfficer : owner;
    await as(docs, async () => {
      await get(DocumentsService).applyChecklist(docs, caseId, checklists[d.dest]!);
      const reqs = await db.documentRequirement.findMany({
        where: { caseId },
        orderBy: { sortOrder: 'asc' },
      });
      const uploads = target >= 2 ? reqs.slice(0, 5) : reqs.slice(0, 1);
      for (const [j, r] of uploads.entries()) {
        const up = await get(DocumentsService).requestUpload(docs, caseId, {
          requirementId: r.id,
          documentType: r.documentType,
          fileName: `${r.documentType.toLowerCase()}-${first!.toLowerCase()}.pdf`,
          contentType: 'application/pdf',
          sizeBytes: samplePdf.length,
        });
        const doc = await db.document.findFirstOrThrow({ where: { id: up.document.id } });
        await get(StorageService).put(doc.fileKey, samplePdf, 'application/pdf');
        // One passport expiring soon, so the "expiring" reminder has something to show.
        const expires = r.requiresExpiry
          ? new Date(Date.now() + (i === 2 && j === 0 ? 20 : 400 + j * 30) * DAY)
              .toISOString()
              .slice(0, 10)
          : null;
        await get(DocumentsService).confirm(docs, doc.id, expires);
        if (j < uploads.length - 1) await get(DocumentsService).verify(docs, doc.id, expires);
      }
    });

    let paidPaisa = 0;
    if (target >= 1) {
      await move('AGREEMENT');
      const fees = [
        {
          label: 'Counselling and application service fee',
          amountPaisa: 6_000_000,
          refundable: true,
        },
        { label: 'Visa documentation support', amountPaisa: 1_500_000, refundable: false },
      ];
      const agreement = await as(counsellor, () =>
        get(AgreementsService).create(
          counsellor,
          caseId,
          shared.createAgreementSchema.parse({ templateId, feeItems: fees }),
        ),
      );
      await as(counsellor, () => get(AgreementsService).send(counsellor, agreement.id));
      if (target >= 2) {
        await requestContext.run(
          { actorType: 'STUDENT', organizationId: orgId, studentId, requestId: 'seed' },
          () =>
            get(AgreementAcknowledgementService).acknowledgeAsStudent(agreement.id, studentId, {
              fullName: d.name,
              ip: '27.34.12.8',
              userAgent: 'Mozilla/5.0 (Android 14) demo',
            }),
        );
        // Payments in two parts, by bank or wallet.
        const total = 7_500_000;
        const due = Math.round((total * (d.paid ?? 0)) / 100);
        const parts =
          due > 0
            ? [Math.min(due, 5_000_000), due - Math.min(due, 5_000_000)].filter((x) => x > 0)
            : [];
        for (const [k, amount] of parts.entries()) {
          await as(accountant, () =>
            get(PaymentsService).create(
              accountant,
              caseId,
              shared.createPaymentSchema.parse({
                amountPaisa: amount,
                method: (['BANK_TRANSFER', 'ESEWA', 'KHALTI', 'CONNECTIPS'] as const)[(i + k) % 4],
                referenceNumber: `DEMO${String(i).padStart(2, '0')}${k}${randomUUID().slice(0, 6).toUpperCase()}`,
                payerName: k === 1 ? `${rest.join(' ')} (parent)` : null,
                receivedAt: backdate(Math.max(1, d.daysAgo - 20 - k * 15)).toISOString(),
              }),
              randomUUID(),
            ),
          );
          paidPaisa += amount;
        }
      }
    }
    for (let s = 2; s <= target; s++) await move(PIPELINE[s]!);

    if (d.end === 'VISA_REFUSED') {
      await move('VISA_REFUSED');
      // Refund the refundable part of the fees, approved and paid out.
      const payment = await as(owner, () => db.payment.findFirstOrThrow({ where: { caseId } }));
      const refund = await as(accountant, () =>
        get(RefundsService).request(
          accountant,
          payment.id,
          {
            amountPaisa: 3_000_000,
            reason: 'Visa refused: 50% of the service fee refunded per the agreement',
          },
          randomUUID(),
        ),
      );
      await as(owner, () => get(RefundsService).approve(owner, refund.body.id));
      await as(accountant, () =>
        get(RefundsService).markPaid(refund.body.id, {
          method: 'BANK_TRANSFER',
          referenceNumber: `NIBL-RF-${i}${Date.now() % 100000}`,
          paidAt: backdate(5).toISOString(),
        }),
      );
    }
    if (d.end === 'CLOSED_LOST')
      await move('CLOSED_LOST', 'Student chose to study in Nepal this year');

    // One case sitting still for too long, for the "stuck" reminder.
    if (d.name === 'Rojan Maharjan') {
      await prisma.unscoped.case.update({
        where: { id: caseId },
        data: { stageEnteredAt: backdate(22) },
      });
    }
    console.log(
      `  ${d.name.padEnd(18)} ${d.dest} ${(d.end ?? d.stage).padEnd(12)} paid NPR ${shared.formatPaisa(paidPaisa)}`,
    );
  }

  // 5. Open enquiries with follow-ups.
  for (const [i, e] of ENQUIRIES.entries()) {
    const counsellor = actorOf(staff.counsellors[i % 3]!);
    await as(counsellor, async () => {
      const enquiry = await get(EnquiriesService).create(
        counsellor,
        shared.createEnquirySchema.parse({
          fullName: e.fullName,
          phone: e.phone,
          source: e.source,
          interestedCountries: [...e.interestedCountries],
          branchId: staff.counsellors[i % 3]!.branchId,
          assignedToId: counsellor.userId,
        }),
      );
      if (e.followUpInDays !== null) {
        await get(EnquiriesService).addFollowUp(counsellor, enquiry.id, {
          dueAt: new Date(Date.now() + e.followUpInDays * DAY).toISOString(),
          note: 'Call about IELTS dates and fees',
        });
      }
      await prisma.unscoped.enquiry.update({
        where: { id: enquiry.id },
        data: { createdAt: backdate(e.daysAgo) },
      });
    });
  }

  // 6. Complaints register.
  await as(owner, async () => {
    const service = get(ComplaintsService);
    const first = await service.create(
      owner,
      shared.createComplaintSchema.parse({
        complainantName: 'Dil Bahadur Karki (father)',
        complainantContact: '9851000301',
        channel: 'WALK_IN',
        receivedAt: backdate(12).toISOString(),
        category: 'FEES_REFUND',
        description:
          'The refund after the visa refusal is taking too long. We were told two weeks.',
        caseNumber: 'C-00007',
      }),
    );
    await service.update(first.id, {
      status: 'RESOLVED',
      resolution:
        'Refund paid by bank transfer; apologised for the delay and shared the reference.',
    });
    await service.create(
      owner,
      shared.createComplaintSchema.parse({
        complainantName: 'Anonymous caller',
        channel: 'PHONE',
        receivedAt: backdate(2).toISOString(),
        category: 'MISREPRESENTATION',
        description: 'Says a social media post promised a guaranteed visa.',
        assignedToId: staff.manager.id,
      }),
    );
  });

  // 7. Today's reminders.
  const scan = await get(ReminderService).runScan();
  console.log(`  reminders created: ${scan.created}`);

  await app.close();
  console.log(
    `\nDemo consultancy ready. Sign in at http://localhost:5180 with any of these (password ${DEMO_PASSWORD}):`,
  );
  for (const [who, email] of <[string, string][]>[
    ['Owner', ownerEmail],
    ['Branch manager (Putalisadak)', `ramesh@${DOMAIN}`],
    ['Counsellor (Putalisadak)', `nisha@${DOMAIN}`],
    ['Counsellor (Lalitpur)', `anil@${DOMAIN}`],
    ['Documentation officer', `gita@${DOMAIN}`],
    ['Accountant', `hari@${DOMAIN}`],
  ]) {
    console.log(`  ${who.padEnd(30)} ${email}`);
  }
  console.log(
    `Student portal: http://localhost:5180/portal/login with e.g. aarati.gurung@mail.example`,
  );
  console.log('(magic links are printed in the API terminal while `pnpm dev` runs)');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
