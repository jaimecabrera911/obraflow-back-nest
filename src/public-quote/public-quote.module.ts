import { Module } from '@nestjs/common';
import { ClientsRepository } from '../crm/clients/clients.repository.js';
import { DealsRepository } from '../crm/deals/deals.repository.js';
import { DatabaseModule } from '../database/database.module.js';
import { LocationsModule } from '../locations/locations.module.js';
import { PublicQuoteController } from './public-quote.controller.js';
import { PublicQuoteRepository } from './public-quote.repository.js';
import { PublicQuoteService } from './public-quote.service.js';

@Module({
  imports: [DatabaseModule, LocationsModule],
  controllers: [PublicQuoteController],
  providers: [PublicQuoteService, PublicQuoteRepository, ClientsRepository, DealsRepository],
})
export class PublicQuoteModule {}
