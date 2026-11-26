import type {
  CaseStage,
  EnquirySource,
  EnquiryStatus,
  Role,
  StudyLevel,
  TransitionOption,
} from '@krama/shared';

/** Response shapes from the API (what the endpoints actually select). */

interface Ref {
  id: string;
  name: string;
}
interface BranchRef extends Ref {
  code: string;
}

export interface StaffMember {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: 'ACTIVE' | 'DISABLED';
  branchId: string | null;
  branch: BranchRef | null;
  lastLoginAt: string | null;
}

export interface CaseListItem {
  id: string;
  caseNumber: string;
  stage: CaseStage;
  stageEnteredAt: string;
  destinationCountry: string;
  intakeYear: number;
  intakeMonth: number;
  studyLevel: StudyLevel | null;
  createdAt: string;
  student: { id: string; firstName: string; lastName: string; phone: string };
  counsellor: Ref | null;
  branch: BranchRef;
}

export interface StageEvent {
  id: string;
  fromStage: CaseStage | null;
  toStage: CaseStage;
  note: string | null;
  createdAt: string;
  actor: Ref | null;
}

export interface CaseDetail extends Omit<CaseListItem, 'student'> {
  counsellorId: string | null;
  branchId: string;
  student: {
    id: string;
    firstName: string;
    middleName: string | null;
    lastName: string;
    phone: string;
    email: string | null;
    dateOfBirth: string | null;
  };
  enquiry: { id: string; source: EnquirySource; createdAt: string } | null;
  stageEvents: StageEvent[];
  agreements: {
    id: string;
    version: number;
    status: AgreementStatus;
    totalFeePaisa: number;
    sentAt: string | null;
    acknowledgedAt: string | null;
    voidedAt: string | null;
  }[];
  transitions: {
    canEdit: boolean;
    hasAcknowledgedAgreement: boolean;
    options: TransitionOption[];
  };
}

export interface EnquiryListItem {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  source: EnquirySource;
  interestedCountries: string[];
  interestedLevel: StudyLevel | null;
  intakeYear: number | null;
  intakeMonth: number | null;
  status: EnquiryStatus;
  nextFollowUpAt: string | null;
  createdAt: string;
  assignedTo: Ref | null;
  branch: BranchRef;
}

export interface FollowUp {
  id: string;
  dueAt: string;
  completedAt: string | null;
  note: string | null;
  outcome: string | null;
  user: Ref;
}

export interface EnquiryDetail extends EnquiryListItem {
  branchId: string;
  assignedToId: string | null;
  message: string | null;
  lostReason: string | null;
  followUps: FollowUp[];
  convertedCase: { id: string; caseNumber: string } | null;
  convertedStudent: { id: string; firstName: string; lastName: string } | null;
}

export interface StudentListItem {
  id: string;
  firstName: string;
  middleName: string | null;
  lastName: string;
  phone: string;
  email: string | null;
  createdAt: string;
  branch: BranchRef;
  _count: { cases: number };
}

export interface StudentDetail extends Omit<StudentListItem, '_count'> {
  branchId: string;
  dateOfBirth: string | null;
  gender: string | null;
  address: string | null;
  guardianName: string | null;
  guardianPhone: string | null;
  passportNumber: string | null;
  passportExpiry: string | null;
  notes: string | null;
  cases: {
    id: string;
    caseNumber: string;
    stage: CaseStage;
    destinationCountry: string;
    intakeYear: number;
    intakeMonth: number;
    counsellor: Ref | null;
  }[];
}

// ───────────── Phase 3: agreements, money, documents ─────────────

export type AgreementStatus = 'DRAFT' | 'SENT' | 'ACKNOWLEDGED' | 'VOID';

export interface FeeItem {
  id: string;
  label: string;
  amountPaisa: number;
  refundable: boolean;
  sortOrder: number;
}

export interface AgreementDetail {
  id: string;
  caseId: string;
  templateId: string;
  version: number;
  supersedesId: string | null;
  status: AgreementStatus;
  totalFeePaisa: number;
  refundPolicy: string;
  admissionConditions: string;
  scholarshipTerms: string;
  renderedBody: string | null;
  pdfKey: string | null;
  pdfSha256: string | null;
  sentAt: string | null;
  ackTokenExpiresAt: string | null;
  linkActive: boolean;
  acknowledgedAt: string | null;
  acknowledgementMethod: 'PORTAL' | 'SIGNED_COPY_UPLOAD' | null;
  acknowledgedName: string | null;
  signedCopyKey: string | null;
  voidedAt: string | null;
  voidReason: string | null;
  feeItems: FeeItem[];
  template: { id: string; name: string; version: number };
  case: {
    id: string;
    caseNumber: string;
    counsellorId: string | null;
    student: { id: string; firstName: string; lastName: string; email: string | null };
  };
  emailed?: boolean;
}

export interface AgreementTemplateListItem {
  id: string;
  key: string;
  version: number;
  name: string;
  createdAt: string;
  _count: { agreements: number };
}

export interface AgreementTemplate extends Omit<AgreementTemplateListItem, '_count'> {
  body: string;
  defaultRefundPolicy: string;
  defaultAdmissionConditions: string;
  defaultScholarshipTerms: string;
  isActive: boolean;
}

export type PaymentMethod =
  'BANK_TRANSFER' | 'ESEWA' | 'KHALTI' | 'FONEPAY' | 'CONNECTIPS' | 'CARD';

interface CaseRef {
  id: string;
  caseNumber: string;
  student: { id: string; firstName: string; lastName: string };
}

export interface Payment {
  id: string;
  caseId: string;
  amountPaisa: number;
  method: PaymentMethod;
  referenceNumber: string;
  payerName: string | null;
  receivedAt: string;
  receiptNumber: string;
  note: string | null;
  voidedAt: string | null;
  voidReason: string | null;
  createdAt: string;
  recordedBy: Ref;
}

export interface LedgerPayment extends Payment {
  branch: { id: string; code: string };
  case: CaseRef;
}

export type RefundStatus = 'REQUESTED' | 'APPROVED' | 'PAID' | 'REJECTED';

export interface Refund {
  id: string;
  caseId: string;
  paymentId: string;
  amountPaisa: number;
  reason: string;
  status: RefundStatus;
  requestedById: string;
  rejectionReason: string | null;
  method: PaymentMethod | null;
  referenceNumber: string | null;
  paidAt: string | null;
  createdAt: string;
  payment: { receiptNumber: string };
  requestedBy: Ref;
  approvedBy: Ref | null;
  case?: CaseRef;
}

export interface CaseFinance {
  agreement: {
    id: string;
    version: number;
    totalFeePaisa: number;
    refundablePaisa: number;
    refundPolicy: string;
  } | null;
  agreedPaisa: number;
  receivedPaisa: number;
  refundedPaisa: number;
  pendingRefundPaisa: number;
  netPaisa: number;
  outstandingPaisa: number;
  payments: Payment[];
  refunds: Refund[];
}

export type DocumentStatus = 'PENDING' | 'UPLOADED' | 'VERIFIED' | 'REJECTED';

export interface CaseDocument {
  id: string;
  caseId: string;
  requirementId: string | null;
  documentType: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  status: DocumentStatus;
  expiresOn: string | null;
  uploadedAt: string | null;
  verifiedAt: string | null;
  rejectionReason: string | null;
  createdAt: string;
  uploadedByUser: Ref | null;
  uploadedByStudentId: string | null;
  verifiedBy: Ref | null;
}

export interface QueueDocument extends CaseDocument {
  case: CaseRef;
}

export interface DocumentRequirement {
  id: string;
  documentType: string;
  label: string;
  description: string | null;
  required: boolean;
  requiresExpiry: boolean;
  requestFromStudent: boolean;
  status: DocumentStatus;
  dueAt: string | null;
  documents: CaseDocument[];
}

export interface CaseDocuments {
  requirements: DocumentRequirement[];
  otherDocuments: CaseDocument[];
}

export interface ChecklistItem {
  documentType: string;
  label: string;
  description: string | null;
  required: boolean;
  requiresExpiry: boolean;
  requestFromStudent: boolean;
}

export interface ChecklistTemplate {
  id: string;
  destinationCountry: string;
  name: string;
  _count?: { items: number };
  items?: ChecklistItem[];
}

export interface PresignedUrl {
  url: string;
  expiresAt: string;
}
