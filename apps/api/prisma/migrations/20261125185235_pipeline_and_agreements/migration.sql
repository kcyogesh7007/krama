-- CreateEnum
CREATE TYPE "CaseStage" AS ENUM ('ENQUIRY', 'COUNSELLING', 'AGREEMENT', 'APPLICATION', 'OFFER', 'PAYMENT', 'VISA_LODGED', 'DECISION', 'DEPARTED', 'CLOSED_WON', 'CLOSED_LOST', 'VISA_REFUSED');

-- CreateEnum
CREATE TYPE "EnquirySource" AS ENUM ('WALK_IN', 'PHONE', 'PUBLIC_FORM', 'FACEBOOK', 'INSTAGRAM', 'TIKTOK', 'REFERRAL', 'EDUCATION_FAIR', 'OTHER');

-- CreateEnum
CREATE TYPE "EnquiryStatus" AS ENUM ('NEW', 'CONTACTED', 'FOLLOW_UP', 'CONVERTED', 'LOST');

-- CreateEnum
CREATE TYPE "AgreementStatus" AS ENUM ('DRAFT', 'SENT', 'ACKNOWLEDGED', 'VOID');

-- CreateEnum
CREATE TYPE "AcknowledgementMethod" AS ENUM ('PORTAL', 'SIGNED_COPY_UPLOAD');

-- CreateTable
CREATE TABLE "students" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "first_name" TEXT NOT NULL,
    "middle_name" TEXT,
    "last_name" TEXT NOT NULL,
    "date_of_birth" DATE,
    "gender" TEXT,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "address" TEXT,
    "guardian_name" TEXT,
    "guardian_phone" TEXT,
    "passport_number" TEXT,
    "passport_expiry" DATE,
    "education_history" JSONB NOT NULL DEFAULT '[]',
    "test_scores" JSONB NOT NULL DEFAULT '[]',
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "students_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "enquiries" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "full_name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "source" "EnquirySource" NOT NULL,
    "interested_countries" TEXT[],
    "interested_level" TEXT,
    "intake_year" INTEGER,
    "intake_month" INTEGER,
    "message" TEXT,
    "status" "EnquiryStatus" NOT NULL DEFAULT 'NEW',
    "assigned_to_id" UUID,
    "next_follow_up_at" TIMESTAMPTZ(3),
    "lost_reason" TEXT,
    "converted_student_id" UUID,
    "converted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "enquiries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "enquiry_follow_ups" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "enquiry_id" UUID NOT NULL,
    "due_at" TIMESTAMPTZ(3) NOT NULL,
    "completed_at" TIMESTAMPTZ(3),
    "note" TEXT,
    "outcome" TEXT,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "enquiry_follow_ups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cases" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "case_number" TEXT NOT NULL,
    "destination_country" CHAR(2) NOT NULL,
    "intake_year" INTEGER NOT NULL,
    "intake_month" INTEGER NOT NULL,
    "study_level" TEXT,
    "stage" "CaseStage" NOT NULL DEFAULT 'COUNSELLING',
    "stage_entered_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "counsellor_id" UUID,
    "enquiry_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "case_stage_events" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "from_stage" "CaseStage",
    "to_stage" "CaseStage" NOT NULL,
    "actor_id" UUID,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "case_stage_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sequences" (
    "organization_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "scope" TEXT NOT NULL DEFAULT '',
    "value" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "sequences_pkey" PRIMARY KEY ("organization_id","name","scope")
);

-- CreateTable
CREATE TABLE "agreement_templates" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "default_refund_policy" TEXT NOT NULL,
    "default_admission_conditions" TEXT NOT NULL,
    "default_scholarship_terms" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agreement_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agreements" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "supersedes_id" UUID,
    "status" "AgreementStatus" NOT NULL DEFAULT 'DRAFT',
    "total_fee_paisa" INTEGER NOT NULL,
    "refund_policy" TEXT NOT NULL,
    "admission_conditions" TEXT NOT NULL,
    "scholarship_terms" TEXT NOT NULL,
    "org_snapshot" JSONB NOT NULL,
    "rendered_body" TEXT,
    "pdf_key" TEXT,
    "pdf_sha256" TEXT,
    "sent_at" TIMESTAMPTZ(3),
    "acknowledged_at" TIMESTAMPTZ(3),
    "acknowledged_by_student_id" UUID,
    "acknowledgement_method" "AcknowledgementMethod",
    "acknowledged_ip" TEXT,
    "acknowledged_user_agent" TEXT,
    "signed_copy_key" TEXT,
    "voided_at" TIMESTAMPTZ(3),
    "void_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "agreements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agreement_fee_items" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "agreement_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "amount_paisa" INTEGER NOT NULL,
    "refundable" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "agreement_fee_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "students_organization_id_branch_id_idx" ON "students"("organization_id", "branch_id");

-- CreateIndex
CREATE INDEX "students_organization_id_last_name_first_name_idx" ON "students"("organization_id", "last_name", "first_name");

-- CreateIndex
CREATE UNIQUE INDEX "students_organization_id_phone_key" ON "students"("organization_id", "phone");

-- CreateIndex
CREATE UNIQUE INDEX "students_organization_id_email_key" ON "students"("organization_id", "email");

-- CreateIndex
CREATE INDEX "enquiries_organization_id_status_created_at_idx" ON "enquiries"("organization_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "enquiries_organization_id_assigned_to_id_next_follow_up_at_idx" ON "enquiries"("organization_id", "assigned_to_id", "next_follow_up_at");

-- CreateIndex
CREATE INDEX "enquiry_follow_ups_organization_id_due_at_idx" ON "enquiry_follow_ups"("organization_id", "due_at");

-- CreateIndex
CREATE UNIQUE INDEX "cases_enquiry_id_key" ON "cases"("enquiry_id");

-- CreateIndex
CREATE INDEX "cases_organization_id_stage_idx" ON "cases"("organization_id", "stage");

-- CreateIndex
CREATE INDEX "cases_organization_id_branch_id_stage_idx" ON "cases"("organization_id", "branch_id", "stage");

-- CreateIndex
CREATE INDEX "cases_organization_id_counsellor_id_idx" ON "cases"("organization_id", "counsellor_id");

-- CreateIndex
CREATE INDEX "cases_organization_id_destination_country_intake_year_intak_idx" ON "cases"("organization_id", "destination_country", "intake_year", "intake_month");

-- CreateIndex
CREATE UNIQUE INDEX "cases_organization_id_case_number_key" ON "cases"("organization_id", "case_number");

-- CreateIndex
CREATE INDEX "case_stage_events_organization_id_case_id_created_at_idx" ON "case_stage_events"("organization_id", "case_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "agreement_templates_organization_id_key_version_key" ON "agreement_templates"("organization_id", "key", "version");

-- CreateIndex
CREATE UNIQUE INDEX "agreements_supersedes_id_key" ON "agreements"("supersedes_id");

-- CreateIndex
CREATE INDEX "agreements_organization_id_case_id_status_idx" ON "agreements"("organization_id", "case_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "agreements_case_id_version_key" ON "agreements"("case_id", "version");

-- AddForeignKey
ALTER TABLE "students" ADD CONSTRAINT "students_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "students" ADD CONSTRAINT "students_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_assigned_to_id_fkey" FOREIGN KEY ("assigned_to_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_converted_student_id_fkey" FOREIGN KEY ("converted_student_id") REFERENCES "students"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enquiry_follow_ups" ADD CONSTRAINT "enquiry_follow_ups_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enquiry_follow_ups" ADD CONSTRAINT "enquiry_follow_ups_enquiry_id_fkey" FOREIGN KEY ("enquiry_id") REFERENCES "enquiries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enquiry_follow_ups" ADD CONSTRAINT "enquiry_follow_ups_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cases" ADD CONSTRAINT "cases_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cases" ADD CONSTRAINT "cases_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cases" ADD CONSTRAINT "cases_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cases" ADD CONSTRAINT "cases_counsellor_id_fkey" FOREIGN KEY ("counsellor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cases" ADD CONSTRAINT "cases_enquiry_id_fkey" FOREIGN KEY ("enquiry_id") REFERENCES "enquiries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "case_stage_events" ADD CONSTRAINT "case_stage_events_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "case_stage_events" ADD CONSTRAINT "case_stage_events_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "case_stage_events" ADD CONSTRAINT "case_stage_events_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sequences" ADD CONSTRAINT "sequences_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agreement_templates" ADD CONSTRAINT "agreement_templates_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agreements" ADD CONSTRAINT "agreements_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agreements" ADD CONSTRAINT "agreements_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agreements" ADD CONSTRAINT "agreements_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "agreement_templates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agreements" ADD CONSTRAINT "agreements_supersedes_id_fkey" FOREIGN KEY ("supersedes_id") REFERENCES "agreements"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agreements" ADD CONSTRAINT "agreements_acknowledged_by_student_id_fkey" FOREIGN KEY ("acknowledged_by_student_id") REFERENCES "students"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agreement_fee_items" ADD CONSTRAINT "agreement_fee_items_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agreement_fee_items" ADD CONSTRAINT "agreement_fee_items_agreement_id_fkey" FOREIGN KEY ("agreement_id") REFERENCES "agreements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Hand-written: rules Prisma's schema language can't express.
-- ---------------------------------------------------------------------------

-- At most one live (non-void) agreement per case.
CREATE UNIQUE INDEX "agreements_one_live_per_case" ON "agreements" ("case_id") WHERE "status" <> 'VOID';

-- Data sanity.
ALTER TABLE "cases" ADD CONSTRAINT "cases_intake_month_check" CHECK ("intake_month" BETWEEN 1 AND 12);
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_intake_month_check" CHECK ("intake_month" IS NULL OR "intake_month" BETWEEN 1 AND 12);
ALTER TABLE "agreements" ADD CONSTRAINT "agreements_total_fee_check" CHECK ("total_fee_paisa" >= 0);
ALTER TABLE "agreement_fee_items" ADD CONSTRAINT "agreement_fee_items_amount_check" CHECK ("amount_paisa" >= 0);
ALTER TABLE "sequences" ADD CONSTRAINT "sequences_value_check" CHECK ("value" >= 0);

-- Second line of defence for the product's core promise: an acknowledged agreement
-- can never change. The only allowed update is voiding it (status, voided_at, void_reason).
-- The service layer enforces this too; this trigger catches bugs and manual SQL.
CREATE FUNCTION "agreements_guard_immutable"() RETURNS trigger AS $$
DECLARE
  allowed text[] := ARRAY['status', 'voided_at', 'void_reason', 'updated_at'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."status" <> 'DRAFT' THEN
      RAISE EXCEPTION 'Only draft agreements can be deleted (agreement %)', OLD."id" USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD."status" = 'VOID' THEN
    RAISE EXCEPTION 'Void agreements cannot be changed (agreement %)', OLD."id" USING ERRCODE = 'check_violation';
  END IF;

  IF OLD."status" = 'ACKNOWLEDGED' THEN
    IF NEW."status" = 'VOID' AND (to_jsonb(NEW) - allowed) = (to_jsonb(OLD) - allowed) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Acknowledged agreements are immutable; create a new version (agreement %)', OLD."id" USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "agreements_guard_immutable"
  BEFORE UPDATE OR DELETE ON "agreements"
  FOR EACH ROW EXECUTE FUNCTION "agreements_guard_immutable"();

-- Fee lines are frozen once the agreement leaves DRAFT.
CREATE FUNCTION "agreement_fee_items_guard"() RETURNS trigger AS $$
DECLARE
  parent_status text;
BEGIN
  SELECT "status" INTO parent_status FROM "agreements"
    WHERE "id" = COALESCE(NEW."agreement_id", OLD."agreement_id");
  IF parent_status IS NOT NULL AND parent_status <> 'DRAFT' THEN
    RAISE EXCEPTION 'Fee items can only change while the agreement is a draft' USING ERRCODE = 'check_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "agreement_fee_items_guard"
  BEFORE INSERT OR UPDATE OR DELETE ON "agreement_fee_items"
  FOR EACH ROW EXECUTE FUNCTION "agreement_fee_items_guard"();

-- Stage history is append-only.
CREATE FUNCTION "case_stage_events_append_only"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Case stage history is append-only' USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "case_stage_events_append_only"
  BEFORE UPDATE OR DELETE ON "case_stage_events"
  FOR EACH ROW EXECUTE FUNCTION "case_stage_events_append_only"();
