import { Module } from '@nestjs/common';
import { DatabaseService } from './database.service.js';

/** Sin @Global: los módulos que usan la base importan DatabaseModule. */
@Module({
  providers: [DatabaseService],
  exports: [DatabaseService],
})
export class DatabaseModule {}
