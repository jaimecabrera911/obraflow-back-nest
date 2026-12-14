import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { MailModule } from '../mail/mail.module.js';
import {
  PlatformController,
  PlatformUsersController,
} from './platform.controller.js';
import { PlatformRepository } from './platform.repository.js';
import { PlatformService } from './platform.service.js';

/** Administración de tenants de plataforma (HU-012). Importa DatabaseModule y MailModule. Sin @Global. */
@Module({
  imports: [DatabaseModule, MailModule],
  controllers: [PlatformController, PlatformUsersController],
  providers: [PlatformService, PlatformRepository],
})
export class PlatformModule {}
