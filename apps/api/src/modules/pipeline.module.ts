import { Module } from '@nestjs/common';
import { CaseStateMachineService } from './cases/case-state-machine.service';
import { CasesController } from './cases/cases.controller';
import { CasesService } from './cases/cases.service';
import { EnquiriesController } from './enquiries/enquiries.controller';
import { EnquiriesService } from './enquiries/enquiries.service';
import { PublicFormsController } from './enquiries/public-forms.controller';
import { StudentsController } from './students/students.controller';
import { StudentsService } from './students/students.service';

/** Enquiries -> students -> cases. One module because the three are tightly linked (conversion). */
@Module({
  controllers: [StudentsController, EnquiriesController, CasesController, PublicFormsController],
  providers: [StudentsService, EnquiriesService, CasesService, CaseStateMachineService],
  exports: [CaseStateMachineService],
})
export class PipelineModule {}
