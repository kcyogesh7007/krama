-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('BANK_TRANSFER', 'ESEWA', 'KHALTI', 'FONEPAY', 'CONNECTIPS', 'CARD');

-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('REQUESTED', 'APPROVED', 'PAID', 'REJECTED');

-- CreateEnum
CREATE TYPE "DocumentStatus" AS ENUM ('PENDING', 'UPLOADED', 'VERIFIED', 'REJECTED');

-- AlterTable
ALTER TABLE "agreements" ADD COLUMN     "ack_token_expires_at" TIMESTAMPTZ(3),
ADD COLUMN     "ack_token_hash" TEXT,
ADD COLUMN     "acknowledged_name" TEXT;

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "amount_paisa" INTEGER NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "reference_number" TEXT NOT NULL,
    "payer_name" TEXT,
    "received_at" TIMESTAMPTZ(3) NOT NULL,
    "receipt_number" TEXT NOT NULL,
    "receipt_pdf_key" TEXT,
    "note" TEXT,
    "recorded_by_id" UUID NOT NULL,
    "voided_at" TIMESTAMPTZ(3),
    "void_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refunds" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "agreement_id" UUID NOT NULL,
    "amount_paisa" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "RefundStatus" NOT NULL DEFAULT 'REQUESTED',
    "requested_by_id" UUID NOT NULL,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "rejection_reason" TEXT,
    "method" "PaymentMethod",
    "reference_number" TEXT,
    "paid_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "idempotency_keys" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "response_status" INTEGER NOT NULL,
    "response_body" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "idempotency_keys_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "checklist_templates" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "destination_country" CHAR(2) NOT NULL,
    "name" TEXT NOT NULL,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "checklist_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "checklist_template_items" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "checklist_template_id" UUID NOT NULL,
    "document_type" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "required" BOOLEAN NOT NULL DEFAULT true,
    "requires_expiry" BOOLEAN NOT NULL DEFAULT false,
    "request_from_student" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "checklist_template_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_requirements" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "document_type" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "required" BOOLEAN NOT NULL DEFAULT true,
    "requires_expiry" BOOLEAN NOT NULL DEFAULT false,
    "request_from_student" BOOLEAN NOT NULL DEFAULT true,
    "status" "DocumentStatus" NOT NULL DEFAULT 'PENDING',
    "due_at" TIMESTAMPTZ(3),
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_requirements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "documents" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "requirement_id" UUID,
    "document_type" TEXT NOT NULL,
    "file_key" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "status" "DocumentStatus" NOT NULL DEFAULT 'PENDING',
    "expires_on" DATE,
    "uploaded_by_user_id" UUID,
    "uploaded_by_student_id" UUID,
    "uploaded_at" TIMESTAMPTZ(3),
    "verified_by_id" UUID,
    "verified_at" TIMESTAMPTZ(3),
    "rejection_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "documents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payments_organization_id_case_id_idx" ON "payments"("organization_id", "case_id");

-- CreateIndex
CREATE INDEX "payments_organization_id_received_at_idx" ON "payments"("organization_id", "received_at");

-- CreateIndex
CREATE UNIQUE INDEX "payments_organization_id_receipt_number_key" ON "payments"("organization_id", "receipt_number");

-- CreateIndex
CREATE UNIQUE INDEX "payments_organization_id_method_reference_number_key" ON "payments"("organization_id", "method", "reference_number");

-- CreateIndex
CREATE INDEX "refunds_organization_id_case_id_idx" ON "refunds"("organization_id", "case_id");

-- CreateIndex
CREATE INDEX "refunds_organization_id_status_idx" ON "refunds"("organization_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "idempotency_keys_organization_id_key_key" ON "idempotency_keys"("organization_id", "key");

-- CreateIndex
CREATE INDEX "checklist_templates_organization_id_destination_country_idx" ON "checklist_templates"("organization_id", "destination_country");

-- CreateIndex
CREATE UNIQUE INDEX "checklist_template_items_checklist_template_id_document_typ_key" ON "checklist_template_items"("checklist_template_id", "document_type");

-- CreateIndex
CREATE INDEX "document_requirements_organization_id_status_idx" ON "document_requirements"("organization_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "document_requirements_case_id_document_type_key" ON "document_requirements"("case_id", "document_type");

-- CreateIndex
CREATE UNIQUE INDEX "documents_file_key_key" ON "documents"("file_key");

-- CreateIndex
CREATE INDEX "documents_organization_id_case_id_idx" ON "documents"("organization_id", "case_id");

-- CreateIndex
CREATE INDEX "documents_organization_id_status_idx" ON "documents"("organization_id", "status");

-- CreateIndex
CREATE INDEX "documents_organization_id_expires_on_idx" ON "documents"("organization_id", "expires_on");

-- CreateIndex
CREATE UNIQUE INDEX "agreements_ack_token_hash_key" ON "agreements"("ack_token_hash");

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_agreement_id_fkey" FOREIGN KEY ("agreement_id") REFERENCES "agreements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checklist_templates" ADD CONSTRAINT "checklist_templates_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checklist_template_items" ADD CONSTRAINT "checklist_template_items_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checklist_template_items" ADD CONSTRAINT "checklist_template_items_checklist_template_id_fkey" FOREIGN KEY ("checklist_template_id") REFERENCES "checklist_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_requirements" ADD CONSTRAINT "document_requirements_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_requirements" ADD CONSTRAINT "document_requirements_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_requirement_id_fkey" FOREIGN KEY ("requirement_id") REFERENCES "document_requirements"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_uploaded_by_user_id_fkey" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_uploaded_by_student_id_fkey" FOREIGN KEY ("uploaded_by_student_id") REFERENCES "students"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_verified_by_id_fkey" FOREIGN KEY ("verified_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Hand-written: rules Prisma's schema language can't express. Prisma doesn't know about these,
-- so never "fix" migration drift by dropping them.
-- ---------------------------------------------------------------------------

-- Agreements: what the student saw must not change.
--   DRAFT        editable; can be sent or voided (not acknowledged directly)
--   SENT         content frozen; only acknowledgement, voiding and the link token may change
--   ACKNOWLEDGED immutable; only voiding
--   VOID         final
CREATE OR REPLACE FUNCTION "agreements_guard_immutable"() RETURNS trigger AS $$
DECLARE
  void_cols text[] := ARRAY['status', 'voided_at', 'void_reason', 'updated_at'];
  sent_cols text[] := ARRAY[
    'status', 'acknowledged_at', 'acknowledged_by_student_id', 'acknowledgement_method',
    'acknowledged_ip', 'acknowledged_user_agent', 'acknowledged_name', 'signed_copy_key',
    'ack_token_hash', 'ack_token_expires_at', 'voided_at', 'void_reason', 'updated_at'];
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
    IF NEW."status" = 'VOID' AND (to_jsonb(NEW) - void_cols) = (to_jsonb(OLD) - void_cols) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Acknowledged agreements are immutable; create a new version (agreement %)', OLD."id" USING ERRCODE = 'check_violation';
  END IF;

  IF OLD."status" = 'SENT' THEN
    IF (to_jsonb(NEW) - sent_cols) = (to_jsonb(OLD) - sent_cols) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Sent agreements cannot be edited; void it and create a new version (agreement %)', OLD."id" USING ERRCODE = 'check_violation';
  END IF;

  -- DRAFT
  IF NEW."status" = 'ACKNOWLEDGED' THEN
    RAISE EXCEPTION 'An agreement must be sent before it is acknowledged (agreement %)', OLD."id" USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

ALTER TABLE "agreements" ADD CONSTRAINT "agreements_sent_has_document_check"
  CHECK ("status" NOT IN ('SENT', 'ACKNOWLEDGED')
         OR ("sent_at" IS NOT NULL AND "rendered_body" IS NOT NULL AND "pdf_key" IS NOT NULL AND "pdf_sha256" IS NOT NULL));
ALTER TABLE "agreements" ADD CONSTRAINT "agreements_acknowledged_has_evidence_check"
  CHECK ("status" <> 'ACKNOWLEDGED' OR ("acknowledged_at" IS NOT NULL AND "acknowledgement_method" IS NOT NULL));

-- Payments: never deleted, never edited. The only changes are attaching the receipt PDF once
-- and voiding (with a reason) once.
ALTER TABLE "payments" ADD CONSTRAINT "payments_amount_check" CHECK ("amount_paisa" > 0);
ALTER TABLE "payments" ADD CONSTRAINT "payments_reference_check" CHECK (length(btrim("reference_number")) >= 3);
ALTER TABLE "payments" ADD CONSTRAINT "payments_void_check" CHECK (("voided_at" IS NULL) = ("void_reason" IS NULL));

CREATE FUNCTION "payments_guard"() RETURNS trigger AS $$
DECLARE
  allowed text[] := ARRAY['receipt_pdf_key', 'voided_at', 'void_reason'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Payments are never deleted; void them instead' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."voided_at" IS NOT NULL AND (NEW."voided_at" IS DISTINCT FROM OLD."voided_at" OR NEW."void_reason" IS DISTINCT FROM OLD."void_reason") THEN
    RAISE EXCEPTION 'A voided payment stays voided' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."receipt_pdf_key" IS NOT NULL AND NEW."receipt_pdf_key" IS DISTINCT FROM OLD."receipt_pdf_key" THEN
    RAISE EXCEPTION 'A receipt cannot be replaced' USING ERRCODE = 'check_violation';
  END IF;
  IF (to_jsonb(NEW) - allowed) <> (to_jsonb(OLD) - allowed) THEN
    RAISE EXCEPTION 'Payments cannot be edited; void and record again' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "payments_guard"
  BEFORE UPDATE OR DELETE ON "payments"
  FOR EACH ROW EXECUTE FUNCTION "payments_guard"();

-- Refunds: amounts and links never change; PAID and REJECTED are final.
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_amount_check" CHECK ("amount_paisa" > 0);
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_paid_has_reference_check"
  CHECK ("status" <> 'PAID' OR ("method" IS NOT NULL AND "reference_number" IS NOT NULL AND "paid_at" IS NOT NULL));
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_rejected_has_reason_check"
  CHECK ("status" <> 'REJECTED' OR "rejection_reason" IS NOT NULL);

CREATE FUNCTION "refunds_guard"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Refunds are never deleted' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."status" IN ('PAID', 'REJECTED') THEN
    RAISE EXCEPTION 'This refund is closed (%)', OLD."status" USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."amount_paisa" <> OLD."amount_paisa" OR NEW."payment_id" <> OLD."payment_id"
     OR NEW."agreement_id" <> OLD."agreement_id" OR NEW."case_id" <> OLD."case_id"
     OR NEW."requested_by_id" <> OLD."requested_by_id" THEN
    RAISE EXCEPTION 'Refund amount and links cannot change' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "refunds_guard"
  BEFORE UPDATE OR DELETE ON "refunds"
  FOR EACH ROW EXECUTE FUNCTION "refunds_guard"();

ALTER TABLE "documents" ADD CONSTRAINT "documents_size_check" CHECK ("size_bytes" > 0);
