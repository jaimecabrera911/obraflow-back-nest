import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module.js';
import { SurveysController } from './surveys.controller.js';
import { SurveysRepository } from './surveys.repository.js';
import { SurveysService } from './surveys.service.js';

/** Levantamientos técnicos y fotografías de trato. Sin @Global: no se exporta nada. */
@Module({
  imports: [DatabaseModule],
  controllers: [SurveysController],
  providers: [SurveysRepository, SurveysService],
})
export class CrmSurveysModule {}
