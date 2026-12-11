import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module.js';
import { LocationsModule } from '../../locations/locations.module.js';
import { ClientsController } from './clients.controller.js';
import { ClientsRepository } from './clients.repository.js';
import { ClientsService } from './clients.service.js';

/** Clientes y contactos comerciales (HU-017). Sin @Global: no se exporta nada, nadie más lo inyecta. */
@Module({
  imports: [DatabaseModule, LocationsModule],
  controllers: [ClientsController],
  providers: [ClientsRepository, ClientsService],
})
export class CrmClientsModule {}
