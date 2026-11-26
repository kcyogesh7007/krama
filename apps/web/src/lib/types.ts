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
    status: 'DRAFT' | 'SENT' | 'ACKNOWLEDGED' | 'VOID';
    sentAt: string | null;
    acknowledgedAt: string | null;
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
