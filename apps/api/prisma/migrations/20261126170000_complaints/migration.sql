-- CreateEnum
CREATE TYPE "ComplaintStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED');

-- CreateEnum
CREATE TYPE "ComplaintCategory" AS ENUM ('FEES_REFUND', 'MISREPRESENTATION', 'DOCUMENTATION', 'SERVICE_QUALITY', 'STAFF_CONDUCT', 'OTHER');

-- CreateTable
CREATE TABLE "complaints" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "reference_number" TEXT NOT NULL,
    "student_id" UUID,
    "case_id" UUID,
    "complainant_name" TEXT NOT NULL,
    "complainant_contact" TEXT,
    "channel" TEXT NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL,
    "category" "ComplaintCategory" NOT NULL,
    "description" TEXT NOT NULL,
    "status" "ComplaintStatus" NOT NULL DEFAULT 'OPEN',
    "assigned_to_id" UUID,
    "resolution" TEXT,
    "resolved_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "complaints_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "complaints_organization_id_status_received_at_idx" ON "complaints"("organization_id", "status", "received_at");

-- CreateIndex
CREATE UNIQUE INDEX "complaints_organization_id_reference_number_key" ON "complaints"("organization_id", "reference_number");

-- AddForeignKey
ALTER TABLE "complaints" ADD CONSTRAINT "complaints_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "complaints" ADD CONSTRAINT "complaints_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "complaints" ADD CONSTRAINT "complaints_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "complaints" ADD CONSTRAINT "complaints_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "cases"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "complaints" ADD CONSTRAINT "complaints_assigned_to_id_fkey" FOREIGN KEY ("assigned_to_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Hand-written: the complaints register keeps what was reported.
-- ---------------------------------------------------------------------------
CREATE FUNCTION "complaints_guard"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Complaints are never deleted; close them with a resolution' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."description" <> OLD."description" OR NEW."received_at" <> OLD."received_at"
     OR NEW."reference_number" <> OLD."reference_number" OR NEW."complainant_name" <> OLD."complainant_name" THEN
    RAISE EXCEPTION 'The original complaint cannot be changed' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "complaints_guard"
  BEFORE UPDATE OR DELETE ON "complaints"
  FOR EACH ROW EXECUTE FUNCTION "complaints_guard"();

ALTER TABLE "complaints" ADD CONSTRAINT "complaints_resolution_check"
  CHECK ("status" NOT IN ('RESOLVED', 'CLOSED') OR "resolution" IS NOT NULL);
